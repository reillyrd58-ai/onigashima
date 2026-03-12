const { v4: uuidv4 } = require('uuid');
const EventEmitter = require('events');
const { pool } = require('../db/connection');
const { broadcastToDevices } = require('./websocket-manager');
const logger = require('../utils/logger');

class DeviceSyncService extends EventEmitter {
  constructor() {
    super();
    this.syncCache = new Map();
    this.pendingSync = new Map();
    this.retryTimeouts = new Map();
    this.MAX_RETRY_ATTEMPTS = 3;
    this.RETRY_DELAY_MS = 1000;
  }

  /**
   * Register or update a device sync state
   * @param {Object} params - Device sync parameters
   * @param {string} params.userId - User ID
   * @param {string} params.deviceId - Device ID
   * @param {string} params.deviceType - Device type (macOS, iOS)
   * @param {Date} params.lastSync - Last sync timestamp
   * @param {string} params.lastReadMessage - Last read message ID
   * @returns {Object} Sync result with changes
   */
  async syncDevice({ userId, deviceId, deviceType, lastSync, lastReadMessage }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Update device state
      const deviceStateQuery = `
        INSERT INTO device_state (
          id, user_id, device_id, device_type, last_sync, 
          last_read_message_id, online_status, sync_version
        ) VALUES (
          $1, $2, $3, $4::device_type, $5, $6, 'online', 1
        )
        ON CONFLICT (device_id) DO UPDATE SET
          last_sync = EXCLUDED.last_sync,
          online_status = 'online',
          sync_version = device_state.sync_version + 1,
          last_read_message_id = COALESCE(EXCLUDED.last_read_message_id, device_state.last_read_message_id)
        RETURNING *;
      `;

      const deviceResult = await client.query(deviceStateQuery, [
        uuidv4(), userId, deviceId, deviceType, lastSync, lastReadMessage
      ]);

      const device = deviceResult.rows[0];

      // Get changes since last sync
      const changes = await this.getChanges({
        userId,
        deviceId,
        since: lastSync || new Date('2000-01-01'),
        client
      });

      await client.query('COMMIT');

      // Broadcast online status
      this.broadcastStatus({
        userId,
        deviceId,
        status: 'online',
        timestamp: new Date()
      });

      return {
        syncId: uuidv4(),
        deviceId,
        syncVersion: device.sync_version,
        changes
      };

    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Device sync failed:', error);
      throw new Error(`Device sync failed: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Get changes since last sync for a device
   * @param {Object} params - Query parameters
   * @param {string} params.userId - User ID
   * @param {string} params.deviceId - Device ID
   * @param {Date} params.since - Timestamp to get changes since
   * @param {Object} params.client - Database client (optional)
   * @returns {Object} Changes object with messages and reads
   */
  async getChanges({ userId, deviceId, since, client }) {
    const dbClient = client || await pool.connect();
    const shouldRelease = !client;

    try {
      // Get new messages
      const messagesQuery = `
        SELECT m.*, c.name as conversation_name
        FROM messages m
        INNER JOIN conversations c ON m.conversation_id = c.id
        WHERE m.user_id = $1 
          AND m.created_at > $2
          AND NOT EXISTS (
            SELECT 1 FROM device_reads dr 
            WHERE dr.device_id = $3 
              AND dr.message_id = m.id
          )
        ORDER BY m.created_at ASC
        LIMIT 1000;
      `;

      const messagesResult = await dbClient.query(messagesQuery, [
        userId, since, deviceId
      ]);

      // Get read status updates from other devices
      const readsQuery = `
        SELECT dr.*, ds.device_type
        FROM device_reads dr
        INNER JOIN device_state ds ON dr.device_id = ds.device_id
        WHERE ds.user_id = $1
          AND dr.device_id != $2
          AND dr.read_at > $3
        ORDER BY dr.read_at ASC
        LIMIT 500;
      `;

      const readsResult = await dbClient.query(readsQuery, [
        userId, deviceId, since
      ]);

      // Get device status changes
      const statusQuery = `
        SELECT device_id, device_type, online_status, last_sync
        FROM device_state
        WHERE user_id = $1
          AND device_id != $2
          AND last_sync > $3;
      `;

      const statusResult = await dbClient.query(statusQuery, [
        userId, deviceId, since
      ]);

      return {
        messages: messagesResult.rows,
        reads: readsResult.rows,
        deviceStatuses: statusResult.rows,
        timestamp: new Date()
      };

    } catch (error) {
      logger.error('Failed to get changes:', error);
      throw new Error(`Failed to get changes: ${error.message}`);
    } finally {
      if (shouldRelease) dbClient.release();
    }
  }

  /**
   * Update read status for a message on a device
   * @param {Object} params - Read status parameters
   * @param {string} params.userId - User ID
   * @param {string} params.deviceId - Device ID
   * @param {string} params.messageId - Message ID
   * @param {string} params.conversationId - Conversation ID
   * @param {Date} params.timestamp - Read timestamp
   * @returns {Object} Update result
   */
  async updateReadStatus({ userId, deviceId, messageId, conversationId, timestamp }) {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // Insert read status
      const readQuery = `
        INSERT INTO device_reads (
          id, device_id, message_id, conversation_id, read_at
        ) VALUES (
          $1, $2, $3, $4, $5
        )
        ON CONFLICT (device_id, message_id) DO UPDATE SET
          read_at = LEAST(EXCLUDED.read_at, device_reads.read_at)
        RETURNING *;
      `;

      const readResult = await client.query(readQuery, [
        uuidv4(), deviceId, messageId, conversationId, timestamp
      ]);

      // Update last read message for device
      const updateDeviceQuery = `
        UPDATE device_state 
        SET last_read_message_id = $1, 
            sync_version = sync_version + 1
        WHERE device_id = $2 AND user_id = $3;
      `;

      await client.query(updateDeviceQuery, [messageId, deviceId, userId]);

      await client.query('COMMIT');

      // Broadcast read status to other devices
      const change = {
        type: 'read',
        deviceId,
        messageId,
        conversationId,
        readAt: timestamp,
        syncVersion: readResult.rows[0].sync_version
      };

      await broadcastToDevices(userId, change, deviceId);

      return {
        success: true,
        messageId,
        timestamp,
        broadcasted: true
      };

    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Failed to update read status:', error);
      throw new Error(`Failed to update read status: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Broadcast device status to other devices
   * @param {Object} params - Status parameters
   * @param {string} params.userId - User ID
   * @param {string} params.deviceId - Device ID
   * @param {string} params.status - Device status
   * @param {Date} params.timestamp - Status timestamp
   */
  async broadcastStatus({ userId, deviceId, status, timestamp }) {
    try {
      const statusUpdate = {
        type: 'device_status',
        deviceId,
        status,
        timestamp
      };

      await broadcastToDevices(userId, statusUpdate, deviceId);
      
      // Update database status
      const updateQuery = `
        UPDATE device_state 
        SET online_status = $1::online_status, last_sync = $2 
        WHERE device_id = $3;
      `;

      await pool.query(updateQuery, [status, timestamp, deviceId]);

    } catch (error) {
      logger.error('Failed to broadcast status:', error);
      // Non-critical error, don't throw
    }
  }

  /**
   * Handle sync conflicts with latest timestamp wins
   * @param {Object} params - Conflict parameters
   * @param {string} params.messageId - Message ID
   * @param {number} params.deviceVersion - Device sync version
   * @param {number} params.serverVersion - Server sync version
   * @returns {Object} Resolution result
   */
  async resolveConflict({ messageId, deviceVersion, serverVersion }) {
    try {
      const query = `
        SELECT m.*, ds.sync_version
        FROM messages m
        LEFT JOIN device_state ds ON ds.last_read_message_id = m.id
        WHERE m.id = $1
        ORDER BY ds.sync_version DESC
        LIMIT 1;
      `;

      const result = await pool.query(query, [messageId]);

      if (!result.rows.length) {
        throw new Error('Message not found');
      }

      const message = result.rows[0];
      const latestVersion = message.sync_version || serverVersion;

      // Latest timestamp wins
      const resolved = latestVersion > deviceVersion;

      return {
        resolved,
        version: latestVersion,
        message: resolved ? message : null,
        strategy: 'latest_timestamp_wins'
      };

    } catch (error) {
      logger.error('Conflict resolution failed:', error);
      throw new Error(`Conflict resolution failed: ${error.message}`);
    }
  }

  /**
   * Retry sync operation with exponential backoff
   * @param {string} deviceId - Device ID
   * @param {Function} operation - Sync operation to retry
   * @param {number} attempt - Current attempt number
   */
  async retrySyncOperation(deviceId, operation, attempt = 1) {
    if (attempt > this.MAX_RETRY_ATTEMPTS) {
      logger.error(`Max retry attempts reached for device ${deviceId}`);
      this.pendingSync.delete(deviceId);
      this.retryTimeouts.delete(deviceId);
      return;
    }

    try {
      await operation();
      this.pendingSync.delete(deviceId);
      this.retryTimeouts.delete(deviceId);
    } catch (error) {
      const delay = this.RETRY_DELAY_MS * Math.pow(2, attempt - 1);
      logger.warn(`Retry attempt ${attempt} for device ${deviceId} in ${delay}ms`);
      
      const timeout = setTimeout(() => {
        this.retrySyncOperation(deviceId, operation, attempt + 1);
      }, delay);

      this.retryTimeouts.set(deviceId, timeout);
    }
  }

  /**
   * Clean up resources
   */
  cleanup() {
    this.retryTimeouts.forEach(timeout => clearTimeout(timeout));
    this.retryTimeouts.clear();
    this.pendingSync.clear();
    this.syncCache.clear();
  }
}

module.exports = new DeviceSyncService();