# Onigashima WebSocket Real-Time Messaging Guide

## Overview

Onigashima Week 4 implements a production-ready WebSocket system for real-time device-to-device messaging. This guide covers architecture, connection lifecycle, message flow, error recovery, and troubleshooting.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                    Backend Server                   │
│            (Node.js + Express + WebSocket)          │
├─────────────────────────────────────────────────────┤
│  WebSocketHandler                                   │
│  ├─ Device Registry (Map<deviceId, WebSocket>)     │
│  ├─ Message Routing (sender → receiver)            │
│  ├─ Connection Management                          │
│  └─ Heartbeat/Ping-Pong (30s interval)            │
│                                                     │
│  MessageService                                     │
│  ├─ Create/Read/Update/Delete messages             │
│  ├─ Status Tracking (pending→sent→delivered→read)  │
│  └─ Database Operations (PostgreSQL)               │
└─────────────────────────────────────────────────────┘
         ↑                              ↑
         │ WebSocket                    │ WebSocket
         │ (URLSessionWebSocketTask)   │ (URLSessionWebSocketTask)
         │                              │
    ┌────────────────┐         ┌────────────────┐
    │  macOS Client  │         │  iPhone Client │
    ├────────────────┤         ├────────────────┤
    │ ChatView       │         │ MessagesView   │
    │ ChatViewModel  │         │ MessagesVM     │
    │ WebSocketMgr   │         │ WebSocketClient│
    │ UserDefaults   │         │ Core Data      │
    └────────────────┘         └────────────────┘
```

## Connection Lifecycle

```
    [Disconnected]
         ↓ connect()
    [Connecting] ← → Error → [Disconnected]
         ↓
    [Connected] ← ← ← Reconnect with backoff
         ↓
    [Ping/Pong active, messages flowing]
         ↓ disconnect() or network error
    [Disconnected]

Auto-Reconnection Flow:
- Connection drops
- Enter reconnection phase
- Exponential backoff: 1s → 2s → 4s → 8s → ... → max 60s
- Max 10 reconnection attempts
- After max attempts: Show error to user
```

## Message Flow

### Sending a Message

```
macOS/iPhone User
    ↓ Types message, hits Send
    ↓
Client ViewModel
    ├─ Create Message object (id, content, sender, receiver, timestamp, status=pending)
    ├─ Add to local messages list
    └─ Send via WebSocket
        ↓
    WebSocketManager.send()
        ├─ Encode Message to JSON
        ├─ Send as URLSessionWebSocket.Message.data()
        └─ Handle send callback (error or success)
            ↓
        Backend WebSocketHandler.handleMessage()
            ├─ Parse incoming message
            ├─ Look up receiver in device registry
            ├─ IF receiver online:
            │   ├─ Send directly via WebSocket
            │   └─ Send delivery confirmation back to sender
            └─ IF receiver offline:
                ├─ Buffer message in messageBuffer[receiverId]
                └─ Store in PostgreSQL with status='pending'
                    ↓
        Receiver connects
            ├─ WebSocketHandler.handleConnect()
            ├─ Flush message buffer
            ├─ Send all buffered messages via WebSocket
            └─ Update status to 'delivered'
                ↓
        Receiver marks as read
            ├─ Send message:status update to sender
            ├─ Update database status='read'
            └─ Send delivery status back to receiver
```

### Receiving a Message

```
Backend sends message
    ↓
Client URLSessionWebSocket.receive()
    ├─ Parse incoming data
    └─ Call onMessageReceived(data)
        ↓
    ViewModel.handleIncomingMessage()
        ├─ Decode JSON to Message
        ├─ Add to local messages list
        ├─ Save to Core Data (iOS) / UserDefaults (macOS)
        └─ Update UI with new message
            ↓
        User sees message
            ├─ Mark as read
            └─ Send status update back to sender
```

## Error Recovery Strategy

### Network Error

**Scenario:** Network connection drops mid-message

**Recovery:**
1. WebSocket detects disconnection
2. Call onDisconnected()
3. Start exponential backoff timer
4. Reconnect with stored deviceId
5. Sync pending messages when reconnected

### Failed Send

**Scenario:** Message send fails (WebSocket error)

**Recovery:**
1. Store message locally (Core Data/UserDefaults)
2. Mark status as `pending` (not `sent`)
3. Retry when reconnected
4. Max 3 retries per message
5. Show user: "Will send when connected"

### Heartbeat Timeout

**Scenario:** No pong response after 2 ping attempts

**Recovery:**
1. Close stale connection
2. Trigger reconnection flow
3. Exponential backoff applies

### Server Crashes

**Scenario:** Backend server goes down

**Recovery:**
1. All clients detect disconnection
2. Exponential backoff reconnection
3. When server comes back up:
   - Clients reconnect
   - Messages buffered in database
   - Auto-sync pending messages
4. No data loss (all messages in database)

## Performance Considerations

### Message Batching
- Server can batch up to 10 messages per WebSocket frame
- Reduces overhead for high-frequency messaging
- Still delivers with <200ms latency

### Ping Frequency
- Heartbeat every 30 seconds
- Adjustable for battery optimization:
  - Normal: 30s
  - Low battery (<20%): 60s
  - Critical battery (<5%): Disable background sync

### Memory Management
- Keep last 1000 messages in memory
- Older messages in database
- Auto-cleanup: Delete messages >30 days old
- iOS uses Core Data for offline access

### Connection Pooling
- Support 100+ concurrent connections
- Efficient device registry (Map<deviceId, WebSocket>)
- Per-connection memory: ~1MB

### CPU Usage
- Idle: <1% (heartbeat only)
- Active messaging: <10%
- Peak load (100 concurrent): <15%

## Troubleshooting Guide

### Connection Fails Immediately

**Symptoms:**
- "Connection Error" banner appears
- Can't send/receive messages
- Immediate disconnect

**Causes:**
1. Server not running
2. Wrong server URL
3. Invalid JWT/auth token
4. Device ID missing or invalid
5. Firewall blocking WebSocket

**Solutions:**
```bash
# Check server is running
curl http://localhost:8080/health

# Verify WebSocket endpoint
wscat -c ws://localhost:8080/ws -H "x-device-id: test-device-123"

# Check logs on server
tail -f server.log

# Verify device ID is set
# macOS: UserDefaults.standard.string(forKey: "currentDeviceId")
# iOS: UserDefaults.standard.string(forKey: "currentDeviceId")
```

### Messages Not Received

**Symptoms:**
- Send succeeds but recipient doesn't see it
- Status shows "sent" but not "delivered"

**Causes:**
1. Recipient offline
2. Message not in database
3. WebSocket message not parsing
4. Recipient app in background

**Solutions:**
1. Check recipient device is online (green dot on sender)
2. Verify message in database:
   ```sql
   SELECT * FROM messages WHERE receiver_id = 'device-id' AND created_at > NOW() - interval '1 hour';
   ```
3. Check browser console for decode errors
4. Enable notifications on recipient device

### Battery Draining Quickly

**Symptoms:**
- Battery depletes 2-3x faster with app running
- Device gets warm

**Causes:**
1. Ping frequency too aggressive
2. Background sync running constantly
3. Network switching (WiFi ↔ cellular)
4. Message processing loop

**Solutions:**
1. Increase ping interval:
   ```swift
   // In WebSocketClient
   private let heartbeatInterval: TimeInterval = 60 // default 30
   ```

2. Reduce sync frequency:
   ```swift
   // In MessagesViewModel
   private let syncInterval: TimeInterval = 60 // default 30
   ```

3. Disable background sync under low battery:
   ```swift
   if UIDevice.current.batteryLevel < 0.2 {
     stopSync()
   }
   ```

4. Monitor battery level:
   ```bash
   # On device, check Settings > Battery > Battery Health
   # Target: >80% health for normal operation
   ```

### High Memory Usage

**Symptoms:**
- App crashes or restarts
- "Memory warning" in Xcode
- Laggy UI when scrolling messages

**Causes:**
1. Too many messages in memory
2. Memory leak in message storage
3. Large attachments not cleaned up

**Solutions:**
1. Limit messages in memory:
   ```swift
   if messages.count > 1000 {
     messages = Array(messages.prefix(1000))
   }
   ```

2. Archive old messages:
   ```swift
   messageService.archive() // Deletes >30 days
   ```

3. Check for leaks in Xcode:
   ```bash
   # Xcode: Product > Profile > Leaks
   # Target: <1-2% memory growth over 10 minutes
   ```

### Inconsistent Message Status

**Symptoms:**
- Message shows "pending" forever
- Status doesn't update to "delivered"
- "read" status not syncing

**Causes:**
1. Status update message lost
2. Database transaction failed
3. Client-server sync mismatch

**Solutions:**
1. Verify server received status update:
   ```sql
   SELECT status, updated_at FROM messages WHERE id = 'msg-id';
   ```

2. Check for transaction errors in logs
3. Manual sync: Pull to refresh on recipient
4. Restart both apps as last resort

## Performance Metrics

| Metric | Target | Acceptable | Alert |
|--------|--------|-----------|-------|
| Message Latency | <100ms | <200ms | >500ms |
| Connection Time | <500ms | <1s | >3s |
| Reconnect Time | <2s | <5s | >10s |
| Memory per Connection | <500KB | <1MB | >2MB |
| CPU (idle) | <1% | <2% | >5% |
| CPU (active) | <10% | <15% | >25% |

## Testing WebSocket Locally

### Using wscat
```bash
# Install
npm install -g wscat

# Connect as device
wscat -c ws://localhost:8080/ws -H "x-device-id: test-device-1"

# Send message
{ "type": "message:send", "receiverId": "test-device-2", "content": "Hello" }

# Receive message
(watches for incoming messages)
```

### Testing Reconnection
```bash
# Terminal 1: Start server
node server.js

# Terminal 2: Connect device 1
wscat -c ws://localhost:8080/ws -H "x-device-id: device-1"

# Terminal 3: Connect device 2
wscat -c ws://localhost:8080/ws -H "x-device-id: device-2"

# Terminal 4: Kill server and restart
kill %1
node server.js

# Clients should reconnect automatically within 5-10 seconds
```

### Load Testing
```bash
# Using autocannon for 100 concurrent connections
npx autocannon -c 100 -d 60 ws://localhost:8080/ws

# Expected results:
# - Connection success rate: >99%
# - Average latency: <100ms
# - No errors or disconnections
```

## Deployment Checklist

- [ ] Backend deployed (Heroku/AWS)
- [ ] Database migrated (messages table created)
- [ ] SSL/TLS certificate valid (wss:// in production)
- [ ] Server monitoring enabled (CPU, memory, connections)
- [ ] Logging configured (errors, connections)
- [ ] Load test passed (100+ concurrent connections)
- [ ] macOS app tested end-to-end
- [ ] iPhone app tested on device and simulator
- [ ] Integration test: macOS ↔ iPhone messaging works
- [ ] Error scenarios tested (network down, server restart)
- [ ] Battery impact measured (<5% drain per hour)

## References

- WebSocket Spec: https://tools.ietf.org/html/rfc6455
- URLSessionWebSocketTask: https://developer.apple.com/documentation/foundation/urlsessionwebsockettask
- Node.js ws library: https://github.com/websockets/ws
- Core Data Concurrency: https://developer.apple.com/documentation/coredata/using_core_data_in_the_background
