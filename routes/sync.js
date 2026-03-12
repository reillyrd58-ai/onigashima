const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const deviceSyncService = require('../device-sync-service');
const { authenticate } = require('../middleware/auth');
const logger = require('../utils/logger');

// Validation middleware
const validateDeviceId = (req, res, next) => {
  const deviceId = req.body.deviceId || req.query.deviceId;
  if (!deviceId || !deviceId.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
    return res.status(400).json({
      error: 'Invalid or missing deviceId',
      code: 'INVALID_DEVICE_ID'
    });
  }
  next();
};

/**
 * POST /sync/device - Register or update device sync state
 * @body {string} deviceId - Device UUID
 * @body {string} deviceType - Device type (macOS, iOS)
 * @body {string} lastSync - Last sync timestamp (ISO 8601)
 * @body {string} lastReadMessage - Last read message ID (optional)
 * @returns {Object} Sync result with changes
 */
router.post('/device', authenticate, validateDeviceId, async (req, res) => {
  try {
    const { deviceId, deviceType, lastSync, lastReadMessage } = req.body;
    const userId = req.user.id;

    // Validate device type
    if (!['macOS', 'iOS'].includes(deviceType)) {
      return res.status(400).json({
        error: 'Invalid device type. Must be macOS or iOS',
        code: 'INVALID_DEVICE_TYPE'
      });
    }

    // Parse lastSync timestamp
    const lastSyncDate = lastSync ? new Date(lastSync) : null;
    if (lastSync && isNaN(lastSyncDate)) {
      return res.status(400).json({
        error: 'Invalid lastSync timestamp',
        code: 'INVALID_TIMESTAMP'
      });
    }

    const result = await deviceSyncService.syncDevice({
      userId,
      deviceId,
      deviceType,
      lastSync: lastSyncDate,
      lastReadMessage
    });

    res.json({
      success: true,
      syncId: result.syncId,
      deviceId: result.deviceId,
      syncVersion: result.syncVersion,
      changes: result.changes,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Device sync error:', error);
    res.status(500).json({
      error: 'Device sync failed',
      code: 'SYNC_ERROR',
      message: error.message
    });
  }
});

/**
 * GET /sync/changes - Get changes since last sync
 * @query {string} deviceId - Device UUID
 * @query {string} since - Timestamp to get changes since (ISO 8601)
 * @returns {Array} Array of new messages and read status updates
 */
router.get('/changes', authenticate, validateDeviceId, async (req, res) => {
  try {
    const { deviceId, since } = req.query;
    const userId = req.user.id;

    if (!since) {
      return res.status(400).json({
        error: 'Missing required parameter: since',
        code: 'MISSING_PARAMETER'
      });
    }

    const sinceDate = new Date(since);
    if (isNaN(sinceDate)) {
      return res.status(400).json({
        error: 'Invalid since timestamp',
        code: 'INVALID_TIMESTAMP'
      });
    }

    const changes = await deviceSyncService.getChanges({
      userId,
      deviceId,
      since: sinceDate
    });

    res.json({
      success: true,
      changes: {
        messages: changes.messages,
        reads: changes.reads,
        deviceStatuses: changes.deviceStatuses
      },
      count: {
        messages: changes.messages.length,
        reads: changes.reads.length,
        statuses: changes.deviceStatuses.length
      },
      timestamp: changes.timestamp,
      deviceId
    });

  } catch (error) {
    logger.error('Get changes error:', error);
    res.status(500).json({
      error: 'Failed to get changes',
      code: 'CHANGES_ERROR',
      message: error.message
    });
  }
});

/**
 * POST /sync/read - Mark message as read on device
 * @body {string} messageId - Message UUID
 * @body {string} deviceId - Device UUID
 * @body {string} conversationId - Conversation UUID
 * @body {string} timestamp - Read timestamp (ISO 8601)
 * @returns {Object} Update result
 */
router.post('/read', authenticate, validateDeviceId, async (req, res) => {
  try {
    const { messageId, deviceId, conversationId, timestamp } = req.body;
    const userId = req.user.id;

    // Validate required fields
    if (!messageId || !conversationId) {
      return res.status(400).json({
        error: 'Missing required fields: messageId, conversationId',
        code: 'MISSING_FIELDS'
      });
    }

    const readTimestamp = timestamp ? new Date(timestamp) : new Date();
    if (isNaN(readTimestamp)) {
      return res.status(400).json({
        error: 'Invalid timestamp',
        code: 'INVALID_TIMESTAMP'
      });
    }

    const result = await deviceSyncService.updateReadStatus({
      userId,
      deviceId,
      messageId,
      conversationId,
      timestamp: readTimestamp
    });

    res.json({
      success: true,
      messageId,
      deviceId,
      timestamp: readTimestamp.toISOString(),
      broadcasted: result.broadcasted
    });

  } catch (error) {
    logger.error('Update read status error:', error);
    res.status(500).json({
      error: 'Failed to update read status',
      code: 'READ_STATUS_ERROR',
      message: error.message
    });
  }
});

/**
 * GET /sync/status - Get device sync status
 * @query {string} userId - User ID (optional, defaults to authenticated user)
 * @returns {Object} Device sync status for all user devices
 */
router.get('/status', authenticate, async (req, res) => {
  try {
    const userId = req.query.userId || req.user.id;
    
    const query = `
      SELECT 
        device_id as id,
        device_type as type,
        online_status as status,
        last_sync as lastSync,
        last_read_message_id as lastRead,
        sync_version as version
      FROM device_state
      WHERE user_id = $1
      ORDER BY last_sync DESC;
    `;

    const result = await require('../db/connection').pool.query(query, [userId]);

    res.json({
      success: true,
      userId,
      devices: result.rows.map(device => ({
        id: device.id,
        type: device.type,
        online: device.status === 'online',
        status: device.status,
        lastSync: device.lastsync,
        lastRead: device.lastread,
        syncVersion: device.version
      })),
      count: result.rows.length,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Get device status error:', error);
    res.status(500).json({
      error: 'Failed to get device status',
      code: 'STATUS_ERROR',
      message: error.message
    });
  }
});

/**
 * POST /sync/conflict - Report and resolve sync conflict
 * @body {string} messageId - Message UUID
 * @body {number} deviceVersion - Device sync version
 * @body {number} serverVersion - Server sync version  
 * @returns {Object} Conflict resolution result
 */
router.post('/conflict', authenticate, async (req, res) => {
  try {
    const { messageId, deviceVersion, serverVersion } = req.body;

    // Validate required fields
    if (!messageId || deviceVersion === undefined || serverVersion === undefined) {
      return res.status(400).json({
        error: 'Missing required fields: messageId, deviceVersion, serverVersion',
        code: 'MISSING_FIELDS'
      });
    }

    const resolution = await deviceSyncService.resolveConflict({
      messageId,
      deviceVersion: parseInt(deviceVersion),
      serverVersion: parseInt(serverVersion)
    });

    res.json({
      success: true,
      resolved: resolution.resolved,
      version: resolution.version,
      message: resolution.message,
      strategy: resolution.strategy,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Conflict resolution error:', error);
    res.status(500).json({
      error: 'Failed to resolve conflict',
      code: 'CONFLICT_ERROR',
      message: error.message
    });
  }
});

module.exports = router;