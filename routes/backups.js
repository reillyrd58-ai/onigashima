const express = require('express');
const router = express.Router();
const BackupService = require('../backup-service');

// Initialize backup service - will be set by the app
let backupService;

/**
 * Initialize the backup routes with dependencies
 * @param {Object} db - Database connection
 * @param {Object} logger - Logger instance
 */
const initializeBackupRoutes = (db, logger) => {
  backupService = new BackupService(db, logger);
  return router;
};

/**
 * Validate request parameters
 */
const validateDeviceId = (req, res, next) => {
  const { deviceId } = req.params;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  
  if (!deviceId || !uuidRegex.test(deviceId)) {
    return res.status(400).json({
      error: 'Invalid device ID format'
    });
  }
  
  next();
};

/**
 * POST /backups - Create a new backup manually
 */
router.post('/backups', async (req, res) => {
  try {
    const { 
      deviceId, 
      includeMessages = true, 
      includeConfig = true, 
      includeState = true 
    } = req.body;

    if (!deviceId) {
      return res.status(400).json({
        error: 'Device ID is required'
      });
    }

    const backup = await backupService.create(deviceId, {
      includeMessages,
      includeConfig,
      includeState,
      backupType: 'manual'
    });

    res.status(201).json({
      backupId: backup.backupId,
      size: backup.size,
      timestamp: backup.timestamp,
      encrypted: backup.encrypted,
      compressionRatio: backup.compressionRatio,
      metadata: backup.metadata
    });

  } catch (error) {
    console.error('Backup creation failed:', error);
    
    if (error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    
    res.status(500).json({
      error: 'Failed to create backup',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * GET /backups/:deviceId - List backups for a device
 */
router.get('/backups/:deviceId', validateDeviceId, async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { limit = 20, offset = 0 } = req.query;

    const limitNum = parseInt(limit, 10);
    const offsetNum = parseInt(offset, 10);

    if (isNaN(limitNum) || limitNum < 1 || limitNum > 100) {
      return res.status(400).json({
        error: 'Invalid limit parameter (1-100)'
      });
    }

    if (isNaN(offsetNum) || offsetNum < 0) {
      return res.status(400).json({
        error: 'Invalid offset parameter'
      });
    }

    const backups = await backupService.list(deviceId, {
      limit: limitNum,
      offset: offsetNum
    });

    res.json({
      backups,
      pagination: {
        limit: limitNum,
        offset: offsetNum,
        count: backups.length
      }
    });

  } catch (error) {
    console.error('Failed to list backups:', error);
    res.status(500).json({
      error: 'Failed to retrieve backups',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * GET /backups/:deviceId/status - Get backup status for a device
 */
router.get('/backups/:deviceId/status', validateDeviceId, async (req, res) => {
  try {
    const { deviceId } = req.params;

    // Get the most recent backup
    const backups = await backupService.list(deviceId, { limit: 1 });
    const lastBackup = backups.length > 0 ? backups[0] : null;

    // Calculate total size
    const allBackups = await backupService.list(deviceId, { limit: 1000 });
    const totalSize = allBackups.reduce((sum, backup) => sum + backup.size, 0);

    // Calculate next backup time (24 hours from last backup)
    let nextBackup = null;
    if (lastBackup) {
      const nextTime = new Date(lastBackup.timestamp);
      nextTime.setHours(nextTime.getHours() + 24);
      nextBackup = nextTime.toISOString();
    }

    res.json({
      deviceId,
      lastBackup: lastBackup ? lastBackup.timestamp : null,
      nextBackup,
      totalSize,
      backupCount: allBackups.length,
      activeBackups: allBackups.filter(b => b.status === 'active').length,
      expiredBackups: allBackups.filter(b => b.status === 'expired').length
    });

  } catch (error) {
    console.error('Failed to get backup status:', error);
    res.status(500).json({
      error: 'Failed to retrieve backup status',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * GET /backups/:deviceId/:backupId - Retrieve a specific backup
 */
router.get('/backups/:deviceId/:backupId', validateDeviceId, async (req, res) => {
  try {
    const { backupId } = req.params;
    const { includeData = false } = req.query;

    const backup = await backupService.retrieve(
      backupId,
      includeData === 'true'
    );

    res.json(backup);

  } catch (error) {
    console.error('Failed to retrieve backup:', error);
    
    if (error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    
    res.status(500).json({
      error: 'Failed to retrieve backup',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * POST /backups/:deviceId/:backupId/restore - Restore from a backup
 */
router.post('/backups/:deviceId/:backupId/restore', validateDeviceId, async (req, res) => {
  try {
    const { backupId } = req.params;
    const { overwrite = false } = req.body;

    const result = await backupService.restore(backupId, { overwrite });

    res.json({
      success: true,
      backupId: result.backupId,
      restoredMessages: result.restoredMessages,
      restoredConfig: result.restoredConfig,
      restoredState: result.restoredState,
      timestamp: result.timestamp
    });

  } catch (error) {
    console.error('Restore failed:', error);
    
    if (error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    
    if (error.message.includes('integrity check failed')) {
      return res.status(422).json({ error: error.message });
    }
    
    res.status(500).json({
      error: 'Failed to restore backup',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * DELETE /backups/:deviceId/:backupId - Delete a backup
 */
router.delete('/backups/:deviceId/:backupId', validateDeviceId, async (req, res) => {
  try {
    const { backupId } = req.params;

    await backupService.delete(backupId);

    res.json({
      success: true,
      message: 'Backup deleted successfully'
    });

  } catch (error) {
    console.error('Failed to delete backup:', error);
    
    if (error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    
    res.status(500).json({
      error: 'Failed to delete backup',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

module.exports = { router, initializeBackupRoutes };