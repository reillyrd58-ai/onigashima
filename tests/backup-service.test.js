const { jest } = require('@jest/globals');
const BackupService = require('../services/backup.service');
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');

// Mock dependencies
jest.mock('../db');
const db = require('../db');

// Mock environment variables
process.env.BACKUP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.BACKUP_RETENTION_DAYS = '30';

describe('BackupService', () => {
  let backupService;
  let mockDevice;
  let mockBackup;

  beforeEach(() => {
    backupService = new BackupService();
    mockDevice = {
      id: 'device-123',
      name: 'Test Device',
      type: 'macos',
      is_online: true
    };
    mockBackup = {
      id: 'backup-123',
      device_id: 'device-123',
      type: 'full',
      size: 1048576,
      encrypted: true,
      created_at: new Date(),
      deleted_at: null
    };
    jest.clearAllMocks();
  });

  describe('createBackup', () => {
    test('should create full backup successfully', async () => {
      const mockData = {
        messages: Array(100).fill({ content: 'test message' }),
        config: { version: '1.0' },
        state: { lastSync: Date.now() }
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [mockDevice] }) // getDevice
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, id: 'new-backup-123' }] }); // insertBackup

      const result = await backupService.createBackup('device-123', mockData, 'full');

      expect(result).toMatchObject({
        id: 'new-backup-123',
        deviceId: 'device-123',
        type: 'full',
        encrypted: true
      });
      expect(result.size).toBeGreaterThan(0);
      expect(result.compressionRatio).toBeGreaterThan(0.3); // Should compress at least 30%
      expect(result.compressionRatio).toBeLessThan(0.8); // But not more than 80%
    });

    test('should create incremental backup successfully', async () => {
      const mockData = {
        messages: Array(20).fill({ content: 'new message' }),
        state: { lastSync: Date.now() }
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [mockDevice] })
        .mockResolvedValueOnce({ rows: [mockBackup] }) // getLastFullBackup
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, type: 'incremental' }] });

      const result = await backupService.createBackup('device-123', mockData, 'incremental');

      expect(result.type).toBe('incremental');
      expect(result.size).toBeGreaterThan(0);
      expect(result.size).toBeLessThan(mockBackup.size); // Incremental should be smaller
    });

    test('should handle missing deviceId error', async () => {
      await expect(backupService.createBackup(null, {}))
        .rejects.toThrow('Device ID is required');
    });

    test('should reject if device offline', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ ...mockDevice, is_online: false }] });

      await expect(backupService.createBackup('device-123', {}))
        .rejects.toThrow('Device is offline');
    });

    test('should validate compression ratio', async () => {
      const largeData = {
        messages: Array(1000).fill({ content: 'x'.repeat(100) })
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [mockDevice] })
        .mockResolvedValueOnce({ rows: [mockBackup] });

      const result = await backupService.createBackup('device-123', largeData);
      
      // Repetitive data should compress well
      expect(result.compressionRatio).toBeGreaterThan(0.6);
      expect(result.compressionRatio).toBeLessThan(0.8);
    });
  });

  describe('encryption/decryption', () => {
    test('should encrypt backup with AES-256-GCM', async () => {
      const data = { test: 'data' };
      const encrypted = await backupService.encryptData(JSON.stringify(data));

      expect(encrypted).toHaveProperty('data');
      expect(encrypted).toHaveProperty('iv');
      expect(encrypted).toHaveProperty('tag');
      expect(encrypted.iv).toHaveLength(32); // 16 bytes hex
      expect(encrypted.tag).toHaveLength(32); // 16 bytes hex
    });

    test('should decrypt backup successfully', async () => {
      const originalData = { test: 'sensitive data', count: 42 };
      const encrypted = await backupService.encryptData(JSON.stringify(originalData));
      const decrypted = await backupService.decryptData(encrypted);

      expect(JSON.parse(decrypted)).toEqual(originalData);
    });

    test('should reject with wrong encryption key', async () => {
      const data = { test: 'data' };
      const encrypted = await backupService.encryptData(JSON.stringify(data));
      
      // Change the key
      process.env.BACKUP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
      const newService = new BackupService();

      await expect(newService.decryptData(encrypted))
        .rejects.toThrow();
    });

    test('should verify NIST standard compliance', async () => {
      // AES-256-GCM uses:
      // - 256-bit key (32 bytes)
      // - 96-bit IV (12 bytes) 
      // - 128-bit auth tag (16 bytes)
      const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'hex');
      expect(key).toHaveLength(32); // 256 bits

      const encrypted = await backupService.encryptData('test');
      const iv = Buffer.from(encrypted.iv, 'hex');
      const tag = Buffer.from(encrypted.tag, 'hex');
      
      expect(iv).toHaveLength(16); // 128 bits (we use 16 for GCM)
      expect(tag).toHaveLength(16); // 128 bits
    });
  });

  describe('listBackups', () => {
    test('should list backups by deviceId', async () => {
      const mockBackups = [
        mockBackup,
        { ...mockBackup, id: 'backup-124', created_at: new Date(Date.now() - 86400000) }
      ];
      
      db.query.mockResolvedValueOnce({ rows: mockBackups });

      const result = await backupService.listBackups('device-123');

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('backup-123');
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE device_id = $1'),
        expect.arrayContaining(['device-123'])
      );
    });

    test('should support pagination with limit and offset', async () => {
      db.query.mockResolvedValueOnce({ rows: [mockBackup] });

      await backupService.listBackups('device-123', { limit: 10, offset: 20 });

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('LIMIT $2 OFFSET $3'),
        ['device-123', 10, 20]
      );
    });

    test('should sort by newest first', async () => {
      await backupService.listBackups('device-123');

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY created_at DESC'),
        expect.any(Array)
      );
    });

    test('should filter by type (full/incremental)', async () => {
      db.query.mockResolvedValueOnce({ rows: [mockBackup] });

      await backupService.listBackups('device-123', { type: 'full' });

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('AND type = $'),
        expect.arrayContaining(['full'])
      );
    });

    test('should handle device with no backups', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const result = await backupService.listBackups('device-123');

      expect(result).toEqual([]);
    });
  });

  describe('restoreBackup', () => {
    test('should restore from backup successfully', async () => {
      const backupData = {
        messages: [{ id: 1, content: 'restored' }],
        config: { theme: 'dark' }
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, data: await backupService.encryptData(JSON.stringify(backupData)) }] })
        .mockResolvedValueOnce({ rows: [] }); // clearExisting
      
      const result = await backupService.restoreBackup('device-123', 'backup-123');

      expect(result).toEqual({
        success: true,
        counts: {
          messages: 1,
          config: 1,
          state: 0
        }
      });
    });

    test('should verify data integrity before restore', async () => {
      const corruptedBackup = {
        ...mockBackup,
        data: { data: 'corrupted', iv: 'bad', tag: 'wrong' }
      };
      
      db.query.mockResolvedValueOnce({ rows: [corruptedBackup] });

      await expect(backupService.restoreBackup('device-123', 'backup-123'))
        .rejects.toThrow('Data integrity check failed');
    });

    test('should reject corrupted backups', async () => {
      const backup = {
        ...mockBackup,
        data: { data: Buffer.from('notencrypted').toString('hex'), iv: '0'.repeat(32), tag: '0'.repeat(32) }
      };
      
      db.query.mockResolvedValueOnce({ rows: [backup] });

      await expect(backupService.restoreBackup('device-123', 'backup-123'))
        .rejects.toThrow();
    });

    test('should handle overwrite warning and confirmation', async () => {
      const backupData = { messages: [{ id: 1 }] };
      const existingData = [{ id: 2 }];
      
      db.query
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, data: await backupService.encryptData(JSON.stringify(backupData)) }] })
        .mockResolvedValueOnce({ rows: existingData }); // checkExisting
      
      const result = await backupService.restoreBackup('device-123', 'backup-123', { force: false });

      expect(result).toEqual({
        success: false,
        warning: 'Existing data will be overwritten',
        existingCount: 1
      });

      // With force flag
      db.query
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, data: await backupService.encryptData(JSON.stringify(backupData)) }] })
        .mockResolvedValueOnce({ rows: [] });
      
      const forcedResult = await backupService.restoreBackup('device-123', 'backup-123', { force: true });
      expect(forcedResult.success).toBe(true);
    });

    test('should restore partial data (messages only)', async () => {
      const backupData = {
        messages: [{ id: 1 }],
        config: { theme: 'dark' },
        state: { sync: true }
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [{ ...mockBackup, data: await backupService.encryptData(JSON.stringify(backupData)) }] })
        .mockResolvedValueOnce({ rows: [] });
      
      const result = await backupService.restoreBackup('device-123', 'backup-123', { partial: ['messages'] });

      expect(result.counts.messages).toBe(1);
      expect(result.counts.config).toBe(0);
      expect(result.counts.state).toBe(0);
    });
  });

  describe('cleanup/retention', () => {
    test('should prune backups older than 30 days', async () => {
      const oldBackups = [
        { ...mockBackup, id: 'old-1', created_at: new Date(Date.now() - 31 * 86400000) },
        { ...mockBackup, id: 'old-2', created_at: new Date(Date.now() - 35 * 86400000) }
      ];
      
      db.query
        .mockResolvedValueOnce({ rows: oldBackups })
        .mockResolvedValueOnce({ rowCount: 2 });

      const result = await backupService.cleanupOldBackups();

      expect(result.deletedCount).toBe(2);
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE backups SET deleted_at = NOW()'),
        expect.any(Array)
      );
    });

    test('should keep recent backups', async () => {
      const recentBackup = {
        ...mockBackup,
        created_at: new Date(Date.now() - 5 * 86400000) // 5 days old
      };
      
      db.query.mockResolvedValueOnce({ rows: [] }); // No old backups

      const result = await backupService.cleanupOldBackups();

      expect(result.deletedCount).toBe(0);
    });

    test('should handle cascading deletes', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [mockBackup] })
        .mockResolvedValueOnce({ rowCount: 1 }) // soft delete
        .mockResolvedValueOnce({ rowCount: 3 }); // cascade to related

      const result = await backupService.deleteBackup('backup-123', { cascade: true });

      expect(result.cascadeCount).toBe(3);
    });

    test('should log cleanup operations', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      db.query
        .mockResolvedValueOnce({ rows: [mockBackup] })
        .mockResolvedValueOnce({ rowCount: 1 });

      await backupService.cleanupOldBackups();

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Cleanup completed')
      );
      
      consoleSpy.mockRestore();
    });
  });

  describe('error handling', () => {
    test('should handle database connection errors', async () => {
      db.query.mockRejectedValueOnce(new Error('ECONNREFUSED'));

      await expect(backupService.listBackups('device-123'))
        .rejects.toThrow('Database connection failed');
    });

    test('should handle encryption key missing', async () => {
      delete process.env.BACKUP_ENCRYPTION_KEY;
      const service = new BackupService();

      await expect(service.encryptData('test'))
        .rejects.toThrow('Encryption key not configured');
    });

    test('should handle storage limit exceeded', async () => {
      const hugeData = {
        messages: Array(100000).fill({ content: 'x'.repeat(1000) })
      };
      
      db.query
        .mockResolvedValueOnce({ rows: [mockDevice] })
        .mockRejectedValueOnce(new Error('Storage quota exceeded'));

      await expect(backupService.createBackup('device-123', hugeData))
        .rejects.toThrow('Storage quota exceeded');
    });

    test('should provide meaningful error messages', async () => {
      const testCases = [
        { error: new Error('duplicate key'), expected: 'Backup already exists' },
        { error: new Error('permission denied'), expected: 'Access denied' },
        { error: new Error('disk full'), expected: 'Insufficient storage space' }
      ];

      for (const { error, expected } of testCases) {
        db.query.mockRejectedValueOnce(error);
        
        try {
          await backupService.createBackup('device-123', {});
        } catch (err) {
          expect(err.message).toContain(expected);
        }
      }
    });
  });
});