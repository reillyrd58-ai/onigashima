const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const { v4: uuidv4 } = require('uuid');
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

class BackupService {
  constructor(db, logger) {
    this.db = db;
    this.logger = logger;
    this.encryptionKey = process.env.BACKUP_ENCRYPTION_KEY;
    if (!this.encryptionKey || this.encryptionKey.length !== 64) {
      throw new Error('BACKUP_ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
    }
  }

  /**
   * Create a new backup for a device
   * @param {string} deviceId - UUID of the device
   * @param {Object} options - Backup options
   * @returns {Object} Backup metadata
   */
  async create(deviceId, options = {}) {
    const {
      includeMessages = true,
      includeConfig = true,
      includeState = true,
      backupType = 'manual'
    } = options;

    try {
      // Verify device exists
      const deviceResult = await this.db.query(
        'SELECT id, name FROM devices WHERE id = $1 AND deleted_at IS NULL',
        [deviceId]
      );

      if (deviceResult.rows.length === 0) {
        throw new Error(`Device ${deviceId} not found`);
      }

      const device = deviceResult.rows[0];
      this.logger.info(`Creating ${backupType} backup for device ${device.name}`);

      // Collect data to backup
      const backupData = {
        deviceId,
        deviceName: device.name,
        timestamp: new Date().toISOString(),
        version: '1.0.0',
        type: backupType
      };

      let messageCount = 0;
      let configSize = 0;
      let stateSize = 0;

      // Backup messages
      if (includeMessages) {
        const messagesResult = await this.db.query(
          `SELECT id, content, sender_id, receiver_id, timestamp, read, 
           metadata FROM messages WHERE device_id = $1 AND deleted_at IS NULL 
           ORDER BY timestamp ASC`,
          [deviceId]
        );
        backupData.messages = messagesResult.rows;
        messageCount = messagesResult.rows.length;
      }

      // Backup device config
      if (includeConfig) {
        const configResult = await this.db.query(
          'SELECT config_data FROM device_configs WHERE device_id = $1',
          [deviceId]
        );
        if (configResult.rows.length > 0) {
          backupData.config = configResult.rows[0].config_data;
          configSize = JSON.stringify(backupData.config).length;
        }
      }

      // Backup device state
      if (includeState) {
        const stateResult = await this.db.query(
          'SELECT state_data FROM device_states WHERE device_id = $1',
          [deviceId]
        );
        if (stateResult.rows.length > 0) {
          backupData.state = stateResult.rows[0].state_data;
          stateSize = JSON.stringify(backupData.state).length;
        }
      }

      // Convert to JSON and get uncompressed size
      const jsonData = JSON.stringify(backupData);
      const uncompressedSize = Buffer.byteLength(jsonData);

      // Compress the data
      const compressedData = await gzip(jsonData);
      const compressedSize = compressedData.length;
      const compressionRatio = ((1 - (compressedSize / uncompressedSize)) * 100).toFixed(2);

      // Encrypt the compressed data
      const encryptedData = await this.encrypt(compressedData);

      // Calculate checksum
      const checksum = crypto.createHash('sha256')
        .update(jsonData)
        .digest('hex');

      // Store in database
      const backupId = uuidv4();
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);

      const metadata = {
        messageCount,
        configSize,
        stateSize,
        checksum,
        compressionRatio: parseFloat(compressionRatio),
        includeMessages,
        includeConfig,
        includeState
      };

      await this.db.query(
        `INSERT INTO backups (
          id, device_id, backup_data, size_bytes, compressed_size,
          backup_type, encryption_algorithm, compression_type,
          expires_at, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          backupId,
          deviceId,
          encryptedData,
          uncompressedSize,
          compressedSize,
          backupType,
          'AES-256-GCM',
          'gzip',
          expiresAt,
          metadata
        ]
      );

      this.logger.info(`Backup ${backupId} created successfully. ` +
        `Size: ${uncompressedSize} -> ${compressedSize} bytes (${compressionRatio}% reduction)`);

      return {
        backupId,
        deviceId,
        size: uncompressedSize,
        compressedSize,
        timestamp: new Date().toISOString(),
        encrypted: true,
        compressionRatio,
        metadata
      };

    } catch (error) {
      this.logger.error('Backup creation failed:', error);
      throw error;
    }
  }

  /**
   * List backups for a device
   * @param {string} deviceId - UUID of the device
   * @param {Object} options - Query options
   * @returns {Array} List of backups
   */
  async list(deviceId, options = {}) {
    const { limit = 20, offset = 0 } = options;

    try {
      const result = await this.db.query(
        `SELECT id, device_id, size_bytes, compressed_size, backup_type,
         created_at, expires_at, metadata
         FROM backups
         WHERE device_id = $1 AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [deviceId, limit, offset]
      );

      return result.rows.map(row => ({
        id: row.id,
        deviceId: row.device_id,
        size: row.size_bytes,
        compressedSize: row.compressed_size,
        timestamp: row.created_at,
        type: row.backup_type,
        status: new Date() > new Date(row.expires_at) ? 'expired' : 'active',
        expiresAt: row.expires_at,
        metadata: row.metadata
      }));

    } catch (error) {
      this.logger.error('Failed to list backups:', error);
      throw error;
    }
  }

  /**
   * Retrieve a specific backup
   * @param {string} backupId - UUID of the backup
   * @param {boolean} fullData - Whether to include the actual backup data
   * @returns {Object} Backup information
   */
  async retrieve(backupId, fullData = false) {
    try {
      const query = fullData
        ? 'SELECT * FROM backups WHERE id = $1 AND deleted_at IS NULL'
        : `SELECT id, device_id, size_bytes, compressed_size, backup_type,
           encryption_algorithm, compression_type, created_at, expires_at, metadata
           FROM backups WHERE id = $1 AND deleted_at IS NULL`;

      const result = await this.db.query(query, [backupId]);

      if (result.rows.length === 0) {
        throw new Error(`Backup ${backupId} not found`);
      }

      const backup = result.rows[0];

      const response = {
        id: backup.id,
        deviceId: backup.device_id,
        timestamp: backup.created_at,
        size: backup.size_bytes,
        compressedSize: backup.compressed_size,
        type: backup.backup_type,
        encrypted: true,
        encryptionAlgorithm: backup.encryption_algorithm,
        compressionType: backup.compression_type,
        expiresAt: backup.expires_at,
        metadata: backup.metadata
      };

      if (fullData && backup.backup_data) {
        // Decrypt and decompress the data
        const decryptedData = await this.decrypt(backup.backup_data);
        const decompressedData = await gunzip(decryptedData);
        response.data = JSON.parse(decompressedData.toString());
      }

      return response;

    } catch (error) {
      this.logger.error('Failed to retrieve backup:', error);
      throw error;
    }
  }

  /**
   * Restore data from a backup
   * @param {string} backupId - UUID of the backup
   * @param {Object} options - Restore options
   * @returns {Object} Restore results
   */
  async restore(backupId, options = {}) {
    const { overwrite = false } = options;

    const client = await this.db.connect();

    try {
      await client.query('BEGIN');

      // Retrieve the full backup
      const backup = await this.retrieve(backupId, true);

      if (!backup.data) {
        throw new Error('Backup data is corrupted or missing');
      }

      // Verify checksum
      const checksum = crypto.createHash('sha256')
        .update(JSON.stringify(backup.data))
        .digest('hex');

      if (checksum !== backup.metadata.checksum) {
        throw new Error('Backup integrity check failed');
      }

      const { deviceId } = backup;
      let restoredMessages = 0;
      let restoredConfig = 0;
      let restoredState = 0;

      // Restore messages
      if (backup.data.messages) {
        if (overwrite) {
          await client.query(
            'UPDATE messages SET deleted_at = NOW() WHERE device_id = $1',
            [deviceId]
          );
        }

        for (const message of backup.data.messages) {
          await client.query(
            `INSERT INTO messages (
              id, device_id, content, sender_id, receiver_id,
              timestamp, read, metadata
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (id) DO NOTHING`,
            [
              message.id,
              deviceId,
              message.content,
              message.sender_id,
              message.receiver_id,
              message.timestamp,
              message.read,
              message.metadata
            ]
          );
          restoredMessages++;
        }
      }

      // Restore config
      if (backup.data.config) {
        await client.query(
          `INSERT INTO device_configs (device_id, config_data)
           VALUES ($1, $2)
           ON CONFLICT (device_id) DO UPDATE
           SET config_data = $2, updated_at = NOW()`,
          [deviceId, backup.data.config]
        );
        restoredConfig = 1;
      }

      // Restore state
      if (backup.data.state) {
        await client.query(
          `INSERT INTO device_states (device_id, state_data)
           VALUES ($1, $2)
           ON CONFLICT (device_id) DO UPDATE
           SET state_data = $2, updated_at = NOW()`,
          [deviceId, backup.data.state]
        );
        restoredState = 1;
      }

      await client.query('COMMIT');

      this.logger.info(`Backup ${backupId} restored successfully`);

      return {
        backupId,
        deviceId,
        restoredMessages,
        restoredConfig,
        restoredState,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      await client.query('ROLLBACK');
      this.logger.error('Restore failed:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Delete a backup (soft delete)
   * @param {string} backupId - UUID of the backup
   * @returns {boolean} Success status
   */
  async delete(backupId) {
    try {
      const result = await this.db.query(
        'UPDATE backups SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL',
        [backupId]
      );

      if (result.rowCount === 0) {
        throw new Error(`Backup ${backupId} not found`);
      }

      this.logger.info(`Backup ${backupId} marked for deletion`);
      return true;

    } catch (error) {
      this.logger.error('Failed to delete backup:', error);
      throw error;
    }
  }

  /**
   * Prune old backups
   * @returns {number} Number of backups pruned
   */
  async prune() {
    try {
      const result = await this.db.query(
        `UPDATE backups 
         SET deleted_at = NOW() 
         WHERE expires_at < NOW() AND deleted_at IS NULL`
      );

      const pruned = result.rowCount;
      if (pruned > 0) {
        this.logger.info(`Pruned ${pruned} expired backups`);
      }

      return pruned;

    } catch (error) {
      this.logger.error('Failed to prune backups:', error);
      throw error;
    }
  }

  /**
   * Encrypt data using AES-256-GCM
   * @param {Buffer} data - Data to encrypt
   * @returns {Buffer} Encrypted data
   */
  async encrypt(data) {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(
      'aes-256-gcm',
      Buffer.from(this.encryptionKey, 'hex'),
      iv
    );

    const encrypted = Buffer.concat([
      cipher.update(data),
      cipher.final()
    ]);

    const authTag = cipher.getAuthTag();

    return Buffer.concat([iv, authTag, encrypted]);
  }

  /**
   * Decrypt data using AES-256-GCM
   * @param {Buffer} encryptedData - Encrypted data
   * @returns {Buffer} Decrypted data
   */
  async decrypt(encryptedData) {
    const iv = encryptedData.slice(0, 16);
    const authTag = encryptedData.slice(16, 32);
    const encrypted = encryptedData.slice(32);

    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      Buffer.from(this.encryptionKey, 'hex'),
      iv
    );

    decipher.setAuthTag(authTag);

    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final()
    ]);
  }
}

module.exports = BackupService;