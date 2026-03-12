const cron = require('node-cron');
const BackupService = require('./backup-service');
const BackupDatabaseSchema = require('./database-backup-schema');

/**
 * Backup Scheduler Service
 * Handles automatic backups, retention management, and health checks
 */
class BackupScheduler {
  constructor(db, logger, config = {}) {
    this.db = db;
    this.logger = logger;
    this.backupService = new BackupService(db, logger);
    this.dbSchema = new BackupDatabaseSchema(process.env.DATABASE_URL);
    
    // Configuration with defaults
    this.config = {
      schedulePattern: config.schedulePattern || '0 2 * * *', // 2 AM daily
      backupIntervalHours: config.backupIntervalHours || 24,
      retentionDays: config.retentionDays || 30,
      maxRetryAttempts: config.maxRetryAttempts || 3,
      retryDelayMs: config.retryDelayMs || 60000, // 1 minute
      emailAlerts: config.emailAlerts || false,
      alertEmail: config.alertEmail || process.env.ADMIN_EMAIL,
      compressionThreshold: config.compressionThreshold || 0.3, // Alert if < 30% compression
      healthCheckInterval: config.healthCheckInterval || '0 */6 * * *' // Every 6 hours
    };

    this.scheduledJobs = [];
    this.backupStats = {
      totalBackups: 0,
      failedBackups: 0,
      totalCompressionRatio: 0,
      lastRunTime: null
    };
  }

  /**
   * Start all scheduled jobs
   */
  start() {
    this.logger.info('Starting backup scheduler...');

    // Schedule automatic backups
    const backupJob = cron.schedule(this.config.schedulePattern, async () => {
      await this.runScheduledBackups();
    });

    this.scheduledJobs.push(backupJob);

    // Schedule health checks
    const healthJob = cron.schedule(this.config.healthCheckInterval, async () => {
      await this.runHealthCheck();
    });

    this.scheduledJobs.push(healthJob);

    // Schedule daily cleanup
    const cleanupJob = cron.schedule('0 3 * * *', async () => {
      await this.runCleanup();
    });

    this.scheduledJobs.push(cleanupJob);

    this.logger.info(`Backup scheduler started with pattern: ${this.config.schedulePattern}`);
  }

  /**
   * Stop all scheduled jobs
   */
  stop() {
    this.logger.info('Stopping backup scheduler...');
    
    this.scheduledJobs.forEach(job => job.stop());
    this.scheduledJobs = [];
    
    this.logger.info('Backup scheduler stopped');
  }

  /**
   * Run scheduled backups for all active devices
   */
  async runScheduledBackups() {
    const startTime = Date.now();
    this.backupStats.lastRunTime = new Date();

    this.logger.info('Starting scheduled backup run...');

    try {
      // Get all active devices
      const devicesResult = await this.db.query(`
        SELECT d.id, d.name, d.last_seen_at,
               MAX(b.created_at) as last_backup_time
        FROM devices d
        LEFT JOIN backups b ON d.id = b.device_id AND b.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
          AND d.status = 'active'
        GROUP BY d.id, d.name, d.last_seen_at
      `);

      const devices = devicesResult.rows;
      this.logger.info(`Found ${devices.length} active devices for backup`);

      let successCount = 0;
      let skipCount = 0;
      let failCount = 0;

      for (const device of devices) {
        try {
          // Check if device needs backup
          if (!this.shouldBackupDevice(device)) {
            this.logger.info(`Skipping backup for device ${device.name} - not due yet`);
            skipCount++;
            continue;
          }

          // Check if device is online
          if (!this.isDeviceOnline(device)) {
            this.logger.warn(`Skipping backup for device ${device.name} - offline`);
            skipCount++;
            continue;
          }

          // Perform backup with retry logic
          await this.backupDeviceWithRetry(device.id, device.name);
          successCount++;

        } catch (error) {
          failCount++;
          this.logger.error(`Failed to backup device ${device.name}:`, error);
          
          if (this.config.emailAlerts) {
            await this.sendAlertEmail(
              `Backup Failed: ${device.name}`,
              `Failed to create backup for device ${device.name}.\nError: ${error.message}`
            );
          }
        }
      }

      const duration = Date.now() - startTime;
      
      this.logger.info(`Scheduled backup run completed in ${duration}ms - ` +
        `Success: ${successCount}, Skipped: ${skipCount}, Failed: ${failCount}`);

      // Update stats
      this.backupStats.totalBackups += successCount;
      this.backupStats.failedBackups += failCount;

    } catch (error) {
      this.logger.error('Scheduled backup run failed:', error);
      
      if (this.config.emailAlerts) {
        await this.sendAlertEmail(
          'Backup Scheduler Error',
          `The scheduled backup run failed with error: ${error.message}`
        );
      }
    }
  }

  /**
   * Check if a device should be backed up
   */
  shouldBackupDevice(device) {
    if (!device.last_backup_time) {
      return true; // Never backed up
    }

    const lastBackup = new Date(device.last_backup_time);
    const hoursSinceBackup = (Date.now() - lastBackup.getTime()) / (1000 * 60 * 60);

    return hoursSinceBackup >= this.config.backupIntervalHours;
  }

  /**
   * Check if a device is online
   */
  isDeviceOnline(device) {
    if (!device.last_seen_at) {
      return false;
    }

    const lastSeen = new Date(device.last_seen_at);
    const minutesSinceLastSeen = (Date.now() - lastSeen.getTime()) / (1000 * 60);

    // Consider device online if seen within last 5 minutes
    return minutesSinceLastSeen <= 5;
  }

  /**
   * Backup a device with retry logic
   */
  async backupDeviceWithRetry(deviceId, deviceName, attempt = 1) {
    try {
      this.logger.info(`Creating backup for device ${deviceName} (attempt ${attempt})`);

      const backup = await this.backupService.create(deviceId, {
        includeMessages: true,
        includeConfig: true,
        includeState: true,
        backupType: 'full'
      });

      // Check compression ratio
      const compressionRatio = parseFloat(backup.compressionRatio) / 100;
      if (compressionRatio < this.config.compressionThreshold) {
        this.logger.warn(`Low compression ratio for ${deviceName}: ${backup.compressionRatio}%`);
      }

      // Update average compression ratio
      this.backupStats.totalCompressionRatio = 
        (this.backupStats.totalCompressionRatio * this.backupStats.totalBackups + compressionRatio) /
        (this.backupStats.totalBackups + 1);

      this.logger.info(`Backup created successfully for ${deviceName}: ${backup.backupId}`);

      return backup;

    } catch (error) {
      if (attempt < this.config.maxRetryAttempts) {
        this.logger.warn(`Backup failed for ${deviceName}, retrying in ${this.config.retryDelayMs}ms...`);
        
        await new Promise(resolve => setTimeout(resolve, this.config.retryDelayMs * attempt));
        
        return this.backupDeviceWithRetry(deviceId, deviceName, attempt + 1);
      }

      throw error;
    }
  }

  /**
   * Run health checks on existing backups
   */
  async runHealthCheck() {
    this.logger.info('Running backup health check...');

    try {
      // Check for corrupted backups
      const result = await this.db.query(`
        SELECT b.id, b.device_id, d.name as device_name, b.created_at
        FROM backups b
        JOIN devices d ON b.device_id = d.id
        WHERE b.deleted_at IS NULL
          AND b.created_at > NOW() - INTERVAL '7 days'
        ORDER BY RANDOM()
        LIMIT 10
      `);

      let corruptedCount = 0;

      for (const backup of result.rows) {
        try {
          // Attempt to retrieve and verify the backup
          await this.backupService.retrieve(backup.id, true);
          this.logger.info(`Health check passed for backup ${backup.id}`);
        } catch (error) {
          corruptedCount++;
          this.logger.error(`Health check failed for backup ${backup.id}:`, error);
          
          // Mark backup as corrupted
          await this.db.query(`
            UPDATE backups 
            SET metadata = metadata || '{"corrupted": true, "corruption_detected_at": "${new Date().toISOString()}"}'::jsonb
            WHERE id = $1
          `, [backup.id]);
        }
      }

      if (corruptedCount > 0 && this.config.emailAlerts) {
        await this.sendAlertEmail(
          'Backup Health Check Alert',
          `Found ${corruptedCount} corrupted backups during health check`
        );
      }

      this.logger.info(`Health check completed. Corrupted backups: ${corruptedCount}`);

    } catch (error) {
      this.logger.error('Health check failed:', error);
    }
  }

  /**
   * Run cleanup job for expired backups
   */
  async runCleanup() {
    this.logger.info('Running backup cleanup job...');

    try {
      const result = await this.dbSchema.runCleanupJob();
      
      this.logger.info(`Cleanup completed: ${result.cleanedCount} backups removed, ` +
        `${(result.freedSpaceBytes / 1024 / 1024).toFixed(2)} MB freed`);

      // Also run the prune method to catch any stragglers
      const pruned = await this.backupService.prune();
      if (pruned > 0) {
        this.logger.info(`Additional ${pruned} backups pruned`);
      }

    } catch (error) {
      this.logger.error('Cleanup job failed:', error);
      
      if (this.config.emailAlerts) {
        await this.sendAlertEmail(
          'Backup Cleanup Failed',
          `The backup cleanup job failed with error: ${error.message}`
        );
      }
    }
  }

  /**
   * Send alert email (placeholder - implement with actual email service)
   */
  async sendAlertEmail(subject, body) {
    // This is a placeholder - integrate with your email service
    this.logger.warn(`EMAIL ALERT - ${subject}: ${body}`);
    
    // Example integration point:
    // await emailService.send({
    //   to: this.config.alertEmail,
    //   subject: `[Onigashima Backup] ${subject}`,
    //   text: body
    // });
  }

  /**
   * Get scheduler statistics
   */
  getStats() {
    return {
      ...this.backupStats,
      isRunning: this.scheduledJobs.length > 0,
      nextBackupRun: this.getNextRunTime(),
      averageCompressionRatio: (this.backupStats.totalCompressionRatio * 100).toFixed(2) + '%'
    };
  }

  /**
   * Get next scheduled run time
   */
  getNextRunTime() {
    // This is a simplified implementation
    // In production, use the cron library's built-in next run calculation
    if (this.backupStats.lastRunTime) {
      const next = new Date(this.backupStats.lastRunTime);
      next.setHours(next.getHours() + this.config.backupIntervalHours);
      return next.toISOString();
    }
    return null;
  }
}

module.exports = BackupScheduler;