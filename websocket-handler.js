// websocket-handler.js
// WebSocket connection management for Onigashima real-time messaging
// Handles device connections, message routing, heartbeat, and auto-reconnection

const { EventEmitter } = require('events');

class WebSocketHandler extends EventEmitter {
  constructor(wss, db) {
    super();
    this.wss = wss;
    this.db = db;
    this.deviceRegistry = new Map(); // deviceId -> WebSocket
    this.connectionStates = new Map(); // deviceId -> {state, lastPing, missedPongs}
    this.messageBuffer = new Map(); // deviceId -> [messages]
    this.HEARTBEAT_INTERVAL = 30000; // 30 seconds
    this.PONG_TIMEOUT = 60000; // 60 seconds
    this.MAX_MISSED_PONGS = 2;
    
    this.initialize();
  }

  initialize() {
    // Set up WebSocket server handlers
    this.wss.on('connection', (ws, req) => {
      const deviceId = req.headers['x-device-id'];
      if (!deviceId) {
        ws.close(1008, 'Device ID required');
        return;
      }

      this.handleConnect(deviceId, ws);
    });

    // Start heartbeat for all connections
    this.startHeartbeat();
  }

  handleConnect(deviceId, ws) {
    // Register device connection
    const existingWs = this.deviceRegistry.get(deviceId);
    if (existingWs) {
      existingWs.close(1000, 'Reconnected from another location');
    }

    this.deviceRegistry.set(deviceId, ws);
    this.connectionStates.set(deviceId, {
      state: 'connected',
      lastPing: Date.now(),
      missedPongs: 0
    });

    console.log(`Device connected: ${deviceId}`);
    this.emit('device:connected', { deviceId });

    // Handle incoming messages
    ws.on('message', (data) => {
      this.handleMessage(deviceId, data);
    });

    // Handle errors
    ws.on('error', (error) => {
      console.error(`WebSocket error for ${deviceId}:`, error);
      this.handleDisconnect(deviceId);
    });

    // Handle disconnect
    ws.on('close', () => {
      this.handleDisconnect(deviceId);
    });

    // Send pending messages
    this.flushMessageBuffer(deviceId);
  }

  handleMessage(deviceId, data) {
    try {
      const message = JSON.parse(data);
      
      switch (message.type) {
        case 'message:send':
          this.routeMessage(deviceId, message);
          break;
        case 'message:status':
          this.handleStatusUpdate(deviceId, message);
          break;
        case 'pong':
          this.handlePong(deviceId);
          break;
        case 'ping':
          this.sendPong(deviceId);
          break;
        default:
          console.warn(`Unknown message type: ${message.type}`);
      }
    } catch (error) {
      console.error(`Error processing message from ${deviceId}:`, error);
    }
  }

  routeMessage(senderDeviceId, message) {
    const { receiverId, content, messageId } = message;
    const recipientWs = this.deviceRegistry.get(receiverId);

    if (recipientWs && recipientWs.readyState === 1) {
      // Recipient online - send immediately
      recipientWs.send(JSON.stringify({
        type: 'message:received',
        from: senderDeviceId,
        content,
        messageId,
        timestamp: new Date().toISOString()
      }), (error) => {
        if (error) {
          console.error(`Failed to send message to ${receiverId}:`, error);
          this.bufferMessage(receiverId, { senderDeviceId, content, messageId });
        } else {
          // Send delivery confirmation
          this.sendDeliveryStatus(senderDeviceId, messageId, 'delivered');
        }
      });
    } else {
      // Recipient offline - buffer message
      this.bufferMessage(receiverId, { senderDeviceId, content, messageId });
      this.sendDeliveryStatus(senderDeviceId, messageId, 'pending');
    }

    // Store in database
    this.db.query(
      `INSERT INTO messages (sender_id, receiver_id, content, status, created_at)
       VALUES ($1, $2, $3, 'pending', NOW())`,
      [senderDeviceId, receiverId, content]
    ).catch(error => {
      console.error('Database error storing message:', error);
    });
  }

  handleStatusUpdate(senderDeviceId, message) {
    const { messageId, status } = message;
    const recipientWs = this.deviceRegistry.get(message.recipientId);

    if (recipientWs && recipientWs.readyState === 1) {
      recipientWs.send(JSON.stringify({
        type: 'message:status',
        messageId,
        status,
        timestamp: new Date().toISOString()
      }));
    }

    // Update in database
    this.db.query(
      `UPDATE messages SET status = $1 WHERE id = $2`,
      [status, messageId]
    ).catch(error => {
      console.error('Database error updating message status:', error);
    });
  }

  startHeartbeat() {
    setInterval(() => {
      for (const [deviceId, ws] of this.deviceRegistry.entries()) {
        const state = this.connectionStates.get(deviceId);
        
        if (!state) continue;

        if (state.missedPongs >= this.MAX_MISSED_PONGS) {
          // Close connection after too many missed pongs
          ws.close(1000, 'Heartbeat timeout');
          this.handleDisconnect(deviceId);
          continue;
        }

        if (ws.readyState === 1) {
          // Send ping
          ws.send(JSON.stringify({ type: 'ping' }), (error) => {
            if (error) {
              console.error(`Failed to send ping to ${deviceId}:`, error);
            }
          });

          state.lastPing = Date.now();
          state.missedPongs++;
        }
      }
    }, this.HEARTBEAT_INTERVAL);
  }

  handlePong(deviceId) {
    const state = this.connectionStates.get(deviceId);
    if (state) {
      state.missedPongs = 0;
    }
  }

  sendPong(deviceId) {
    const ws = this.deviceRegistry.get(deviceId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'pong' }));
    }
  }

  sendDeliveryStatus(deviceId, messageId, status) {
    const ws = this.deviceRegistry.get(deviceId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'message:status',
        messageId,
        status,
        timestamp: new Date().toISOString()
      }));
    }
  }

  bufferMessage(deviceId, message) {
    if (!this.messageBuffer.has(deviceId)) {
      this.messageBuffer.set(deviceId, []);
    }
    this.messageBuffer.get(deviceId).push(message);
  }

  flushMessageBuffer(deviceId) {
    const messages = this.messageBuffer.get(deviceId);
    if (!messages || messages.length === 0) return;

    const ws = this.deviceRegistry.get(deviceId);
    if (ws && ws.readyState === 1) {
      messages.forEach(message => {
        ws.send(JSON.stringify({
          type: 'message:received',
          from: message.senderDeviceId,
          content: message.content,
          messageId: message.messageId,
          timestamp: new Date().toISOString()
        }));
      });
      this.messageBuffer.delete(deviceId);
    }
  }

  handleDisconnect(deviceId) {
    this.deviceRegistry.delete(deviceId);
    this.connectionStates.delete(deviceId);
    console.log(`Device disconnected: ${deviceId}`);
    this.emit('device:disconnected', { deviceId });
  }

  broadcast(message) {
    for (const [deviceId, ws] of this.deviceRegistry.entries()) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(message));
      }
    }
  }

  getConnectionStatus(deviceId) {
    return this.connectionStates.get(deviceId);
  }

  getDeviceCount() {
    return this.deviceRegistry.size;
  }
}

module.exports = WebSocketHandler;
