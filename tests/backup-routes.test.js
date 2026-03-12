const request = require('supertest');
const express = require('express');
const { jest } = require('@jest/globals');

// Mock the backup service
jest.mock('../services/backup.service');
const BackupService = require('../services/backup.service');

// Import router
const backupRouter = require('../routes/backup.routes');

// Create test app
const app = express();
app.use(express.json());
app.use('/api/backups', backupRouter);

describe('Backup Routes', () => {
  let mockBackupService;

  beforeEach(() => {
    mockBackupService = {
      createBackup: jest.fn(),
      listBackups: jest.fn(),
      getBackup: jest.fn(),
      restoreBackup: jest.fn(),
      deleteBackup: jest.fn(),
      getBackupStatus: jest.fn()
    };
    BackupService.mockImplementation(() => mockBackupService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /backups', () => {
    test('should create backup with valid request body', async () => {
      const mockBackup = {
        id: 'backup-123',
        deviceId: 'device-123',
        type: 'full',
        size: 1048576,
        timestamp: new Date().toISOString(),
        encrypted: true,
        compressionRatio: 0.65
      };

      mockBackupService.createBackup.mockResolvedValue(mockBackup);

      const response = await request(app)
        .post('/api/backups')
        .send({
          deviceId: 'device-123',
          type: 'full',
          data: {
            messages: [{ content: 'test' }],
            config: { theme: 'dark' }
          }
        });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        backupId: 'backup-123',
        size: 1048576,
        timestamp: expect.any(String)
      });
    });

    test('should validate request body', async () => {
      const response = await request(app)
        .post('/api/backups')
        .send({
          // Missing deviceId
          type: 'full'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('deviceId is required');
    });

    test('should return 201 status on success', async () => {
      mockBackupService.createBackup.mockResolvedValue({
        id: 'backup-123',
        deviceId: 'device-123',
        size: 1000,
        timestamp: new Date()
      });

      const response = await request(app)
        .post('/api/backups')
        .send({
          deviceId: 'device-123',
          type: 'full',
          data: {}
        });

      expect(response.status).toBe(201);
    });

    test('should return 400 on invalid input', async () => {
      const invalidRequests = [
        { deviceId: '', type: 'full' }, // Empty deviceId
        { deviceId: 'device-123', type: 'invalid' }, // Invalid type
        { deviceId: 'device-123' }, // Missing type
        {} // Empty body
      ];

      for (const invalidBody of invalidRequests) {
        const response = await request(app)
          .post('/api/backups')
          .send(invalidBody);

        expect(response.status).toBe(400);
      }
    });
  });

  describe('GET /backups/:deviceId', () => {
    test('should list backups with query params', async () => {
      const mockBackups = [
        { id: 'backup-1', type: 'full', size: 1000 },
        { id: 'backup-2', type: 'incremental', size: 500 }
      ];

      mockBackupService.listBackups.mockResolvedValue(mockBackups);

      const response = await request(app)
        .get('/api/backups/device-123')
        .query({ limit: 10, offset: 0 });

      expect(response.status).toBe(200);
      expect(response.body.backups).toHaveLength(2);
      expect(mockBackupService.listBackups).toHaveBeenCalledWith('device-123', {
        limit: 10,
        offset: 0
      });
    });

    test('should return array of backups', async () => {
      mockBackupService.listBackups.mockResolvedValue([
        { id: 'backup-1', createdAt: new Date() }
      ]);

      const response = await request(app)
        .get('/api/backups/device-123');

      expect(response.body.backups).toBeInstanceOf(Array);
      expect(response.body.backups[0]).toHaveProperty('id');
    });

    test('should handle pagination correctly', async () => {
      const allBackups = Array.from({ length: 25 }, (_, i) => ({
        id: `backup-${i}`,
        type: 'full'
      }));

      mockBackupService.listBackups
        .mockResolvedValueOnce(allBackups.slice(0, 10))
        .mockResolvedValueOnce(allBackups.slice(10, 20))
        .mockResolvedValueOnce(allBackups.slice(20, 25));

      // First page
      const page1 = await request(app)
        .get('/api/backups/device-123')
        .query({ limit: 10, offset: 0 });
      expect(page1.body.backups).toHaveLength(10);

      // Second page
      const page2 = await request(app)
        .get('/api/backups/device-123')
        .query({ limit: 10, offset: 10 });
      expect(page2.body.backups).toHaveLength(10);

      // Last page
      const page3 = await request(app)
        .get('/api/backups/device-123')
        .query({ limit: 10, offset: 20 });
      expect(page3.body.backups).toHaveLength(5);
    });

    test('should return 200 on success', async () => {
      mockBackupService.listBackups.mockResolvedValue([]);

      const response = await request(app)
        .get('/api/backups/device-123');

      expect(response.status).toBe(200);
    });
  });

  describe('GET /backups/:deviceId/:backupId', () => {
    test('should return backup metadata', async () => {
      const mockBackup = {
        id: 'backup-123',
        deviceId: 'device-123',
        type: 'full',
        size: 2097152,
        encrypted: true,
        compressionRatio: 0.68,
        createdAt: new Date().toISOString()
      };

      mockBackupService.getBackup.mockResolvedValue(mockBackup);

      const response = await request(app)
        .get('/api/backups/device-123/backup-123');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: 'backup-123',
        size: 2097152,
        type: 'full',
        encrypted: true
      });
    });

    test('should return 404 if not found', async () => {
      mockBackupService.getBackup.mockResolvedValue(null);

      const response = await request(app)
        .get('/api/backups/device-123/nonexistent');

      expect(response.status).toBe(404);
      expect(response.body.error).toContain('Backup not found');
    });

    test('should include size, type, encryption info', async () => {
      mockBackupService.getBackup.mockResolvedValue({
        id: 'backup-123',
        size: 1500000,
        type: 'incremental',
        encrypted: true,
        encryptionMethod: 'AES-256-GCM',
        compressionRatio: 0.72
      });

      const response = await request(app)
        .get('/api/backups/device-123/backup-123');

      expect(response.body).toHaveProperty('size', 1500000);
      expect(response.body).toHaveProperty('type', 'incremental');
      expect(response.body).toHaveProperty('encrypted', true);
      expect(response.body).toHaveProperty('encryptionMethod');
    });
  });

  describe('POST /backups/:deviceId/:backupId/restore', () => {
    test('should validate backup integrity first', async () => {
      mockBackupService.getBackup.mockResolvedValue({
        id: 'backup-123',
        valid: true
      });
      mockBackupService.restoreBackup.mockResolvedValue({
        success: true,
        counts: { messages: 100, config: 1, state: 1 }
      });

      const response = await request(app)
        .post('/api/backups/device-123/backup-123/restore')
        .send({ validate: true });

      expect(mockBackupService.getBackup).toHaveBeenCalledFirst();
      expect(response.status).toBe(200);
    });

    test('should trigger restore operation', async () => {
      mockBackupService.restoreBackup.mockResolvedValue({
        success: true,
        counts: { messages: 50, config: 1, state: 1 }
      });

      const response = await request(app)
        .post('/api/backups/device-123/backup-123/restore')
        .send({});

      expect(mockBackupService.restoreBackup).toHaveBeenCalledWith(
        'device-123',
        'backup-123',
        expect.any(Object)
      );
    });

    test('should return restore status', async () => {
      mockBackupService.restoreBackup.mockResolvedValue({
        success: true,
        status: 'completed',
        duration: 2500,
        counts: { messages: 75, config: 1, state: 1 }
      });

      const response = await request(app)
        .post('/api/backups/device-123/backup-123/restore')
        .send({});

      expect(response.body).toHaveProperty('status', 'completed');
      expect(response.body).toHaveProperty('duration');
    });

    test('should handle overwrite conflicts', async () => {
      mockBackupService.restoreBackup.mockResolvedValue({
        success: false,
        warning: 'Existing data will be overwritten',
        existingCount: 25
      });

      const response = await request(app)
        .post('/api/backups/device-123/backup-123/restore')
        .send({ force: false });

      expect(response.status).toBe(409);
      expect(response.body.warning).toContain('overwritten');
      expect(response.body.existingCount).toBe(25);
    });

    test('should return 200 with counts', async () => {
      const restoreResult = {
        success: true,
        counts: {
          messages: 150,
          config: 1,
          state: 1
        }
      };

      mockBackupService.restoreBackup.mockResolvedValue(restoreResult);

      const response = await request(app)
        .post('/api/backups/device-123/backup-123/restore')
        .send({ force: true });

      expect(response.status).toBe(200);
      expect(response.body.counts).toEqual({
        messages: 150,
        config: 1,
        state: 1
      });
    });
  });

  describe('DELETE /backups/:deviceId/:backupId', () => {
    test('should soft delete backup', async () => {
      mockBackupService.deleteBackup.mockResolvedValue({
        success: true,
        deletedAt: new Date().toISOString()
      });

      const response = await request(app)
        .delete('/api/backups/device-123/backup-123');

      expect(mockBackupService.deleteBackup).toHaveBeenCalledWith('backup-123', {
        soft: true
      });
    });

    test('should return 204 on success', async () => {
      mockBackupService.deleteBackup.mockResolvedValue({ success: true });

      const response = await request(app)
        .delete('/api/backups/device-123/backup-123');

      expect(response.status).toBe(204);
    });

    test('should exclude deleted backups from list', async () => {
      // First, delete a backup
      mockBackupService.deleteBackup.mockResolvedValue({ success: true });
      await request(app).delete('/api/backups/device-123/backup-to-delete');

      // Then list should exclude it
      mockBackupService.listBackups.mockResolvedValue([
        { id: 'backup-1', deletedAt: null },
        { id: 'backup-2', deletedAt: null }
        // backup-to-delete is not in the list
      ]);

      const listResponse = await request(app)
        .get('/api/backups/device-123');

      expect(listResponse.body.backups).toHaveLength(2);
      expect(listResponse.body.backups.find(b => b.id === 'backup-to-delete')).toBeUndefined();
    });
  });

  describe('GET /backups/:deviceId/status', () => {
    test('should return lastBackup timestamp', async () => {
      const lastBackupTime = new Date(Date.now() - 3600000).toISOString();
      mockBackupService.getBackupStatus.mockResolvedValue({
        lastBackup: lastBackupTime,
        nextBackup: new Date(Date.now() + 3600000).toISOString(),
        totalSize: 5242880
      });

      const response = await request(app)
        .get('/api/backups/device-123/status');

      expect(response.body.lastBackup).toBe(lastBackupTime);
    });

    test('should return nextBackup timestamp', async () => {
      const nextBackupTime = new Date(Date.now() + 7200000).toISOString();
      mockBackupService.getBackupStatus.mockResolvedValue({
        lastBackup: new Date().toISOString(),
        nextBackup: nextBackupTime,
        totalSize: 3000000
      });

      const response = await request(app)
        .get('/api/backups/device-123/status');

      expect(response.body.nextBackup).toBe(nextBackupTime);
    });

    test('should return totalSize in bytes', async () => {
      mockBackupService.getBackupStatus.mockResolvedValue({
        lastBackup: new Date().toISOString(),
        nextBackup: new Date(Date.now() + 86400000).toISOString(),
        totalSize: 10485760 // 10MB
      });

      const response = await request(app)
        .get('/api/backups/device-123/status');

      expect(response.body.totalSize).toBe(10485760);
      expect(typeof response.body.totalSize).toBe('number');
    });

    test('should return 200 with all fields', async () => {
      mockBackupService.getBackupStatus.mockResolvedValue({
        lastBackup: new Date().toISOString(),
        nextBackup: new Date(Date.now() + 86400000).toISOString(),
        totalSize: 2097152,
        backupCount: 5,
        oldestBackup: new Date(Date.now() - 7 * 86400000).toISOString()
      });

      const response = await request(app)
        .get('/api/backups/device-123/status');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('lastBackup');
      expect(response.body).toHaveProperty('nextBackup');
      expect(response.body).toHaveProperty('totalSize');
      expect(response.body).toHaveProperty('backupCount');
      expect(response.body).toHaveProperty('oldestBackup');
    });
  });

  describe('Error responses', () => {
    test('should return 400 for invalid input', async () => {
      mockBackupService.createBackup.mockRejectedValue(new Error('Invalid data format'));

      const response = await request(app)
        .post('/api/backups')
        .send({
          deviceId: 'device-123',
          type: 'full',
          data: 'invalid'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Invalid');
    });

    test('should return 401 for unauthorized access', async () => {
      mockBackupService.listBackups.mockRejectedValue(new Error('Unauthorized access'));

      const response = await request(app)
        .get('/api/backups/device-123')
        .set('Authorization', 'Bearer invalid-token');

      expect(response.status).toBe(401);
      expect(response.body.error).toContain('Unauthorized');
    });

    test('should return 404 for backup not found', async () => {
      mockBackupService.getBackup.mockResolvedValue(null);

      const response = await request(app)
        .get('/api/backups/device-123/nonexistent-backup');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('Backup not found');
    });

    test('should return 500 with error message for server errors', async () => {
      mockBackupService.createBackup.mockRejectedValue(new Error('Database connection failed'));

      const response = await request(app)
        .post('/api/backups')
        .send({
          deviceId: 'device-123',
          type: 'full',
          data: {}
        });

      expect(response.status).toBe(500);
      expect(response.body.error).toContain('Database connection failed');
    });
  });
});