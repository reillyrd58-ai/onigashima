const request = require('supertest');
const WebSocket = require('ws');
const DeviceSyncService = require('../services/device-sync-service');
const app = require('../app');
const { EventEmitter } = require('events');

// Mock dependencies
jest.mock('ws');
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    req.user = { id: 1, email: 'test@example.com' };
    next();
  }
}));

describe('Device Sync Service Tests', () => {
  let syncService;
  let mockDb;
  let mockPubSub;
  let mockWsServer;

  beforeEach(() => {
    mockDb = {
      query: jest.fn(),
      transaction: jest.fn()
    };
    
    mockPubSub = new EventEmitter();
    mockPubSub.publish = jest.fn();
    mockPubSub.subscribe = jest.fn();
    
    mockWsServer = {
      clients: new Set(),
      on: jest.fn()
    };
    
    syncService = new DeviceSyncService(mockDb, mockPubSub, mockWsServer);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Delta Sync', () => {
    test('should get changes since last sync', async () => {
      const mockChanges = [
        { id: 1, type: 'message', data: {}, timestamp: new Date() },
        { id: 2, type: 'read_status', data: {}, timestamp: new Date() }
      ];
      
      mockDb.query.mockResolvedValueOnce({ rows: mockChanges });
      
      const changes = await syncService.getChangesSince({
        deviceId: 'device-123',
        userId: 1,
        lastSyncTimestamp: '2024-01-01T00:00:00Z'
      });

      expect(changes).toHaveLength(2);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE timestamp >'),
        expect.arrayContaining(['2024-01-01T00:00:00Z'])
      );
    });

    test('should handle empty delta', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [] });
      
      const changes = await syncService.getChangesSince({
        deviceId: 'device-123',
        userId: 1,
        lastSyncTimestamp: new Date().toISOString()
      });

      expect(changes).toHaveLength(0);
    });

    test('should batch large deltas', async () => {
      const largeChanges = Array(1000).fill(null).map((_, i) => ({
        id: i,
        type: 'message',
        data: { content: `Message ${i}` }
      }));
      
      mockDb.query.mockResolvedValueOnce({ rows: largeChanges });
      
      const changes = await syncService.getChangesSince({
        deviceId: 'device-123',
        userId: 1,
        lastSyncTimestamp: '2024-01-01T00:00:00Z',
        limit: 100
      });

      expect(changes).toHaveLength(100);
      expect(changes[99]).toHaveProperty('hasMore', true);
    });
  });

  describe('Read Status Sync', () => {
    test('should track read status per device', async () => {
      await syncService.markAsRead({
        deviceId: 'device-123',
        userId: 1,
        messageIds: [1, 2, 3],
        conversationId: 100
      });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO device_read_status'),
        expect.arrayContaining(['device-123', 1, [1, 2, 3]])
      );
    });

    test('should propagate read status to other devices', async () => {
      const spy = jest.spyOn(mockPubSub, 'publish');
      
      await syncService.markAsRead({
        deviceId: 'device-123',
        userId: 1,
        messageIds: [1, 2],
        conversationId: 100
      });

      expect(spy).toHaveBeenCalledWith(
        'sync:read_status',
        expect.objectContaining({
          deviceId: 'device-123',
          messageIds: [1, 2]
        })
      );
    });

    test('should get unread counts by device', async () => {
      mockDb.query.mockResolvedValueOnce({
        rows: [
          { conversation_id: 100, unread_count: 5 },
          { conversation_id: 101, unread_count: 2 }
        ]
      });

      const counts = await syncService.getUnreadCounts({
        deviceId: 'device-123',
        userId: 1
      });

      expect(counts).toHaveProperty('100', 5);
      expect(counts).toHaveProperty('101', 2);
    });
  });

  describe('Conflict Resolution', () => {
    test('should resolve conflicts with latest timestamp', async () => {
      const conflict1 = {
        messageId: 1,
        content: 'Version A',
        timestamp: new Date('2024-01-01T10:00:00Z')
      };
      
      const conflict2 = {
        messageId: 1,
        content: 'Version B',
        timestamp: new Date('2024-01-01T10:00:01Z')
      };

      const resolved = await syncService.resolveConflict([conflict1, conflict2]);
      
      expect(resolved).toEqual(conflict2);
    });

    test('should handle concurrent edits', async () => {
      mockDb.transaction.mockImplementation(async (callback) => {
        return callback({
          query: mockDb.query,
          rollback: jest.fn(),
          commit: jest.fn()
        });
      });

      const edit1 = syncService.applyEdit({
        deviceId: 'device-1',
        messageId: 1,
        content: 'Edit 1'
      });

      const edit2 = syncService.applyEdit({
        deviceId: 'device-2',
        messageId: 1,
        content: 'Edit 2'
      });

      await Promise.all([edit1, edit2]);

      // Should have applied both with conflict resolution
      expect(mockDb.query).toHaveBeenCalledTimes(4); // 2 reads, 2 writes
    });
  });

  describe('Offline Queue', () => {
    test('should queue changes when offline', async () => {
      await syncService.queueOfflineChange({
        deviceId: 'device-123',
        type: 'message',
        data: { content: 'Offline message' }
      });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO offline_queue'),
        expect.any(Array)
      );
    });

    test('should retry queued changes on reconnect', async () => {
      mockDb.query.mockResolvedValueOnce({
        rows: [
          { id: 1, type: 'message', data: {}, retry_count: 0 },
          { id: 2, type: 'read_status', data: {}, retry_count: 1 }
        ]
      });

      await syncService.processOfflineQueue('device-123');

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT FROM offline_queue'),
        expect.any(Array)
      );
    });

    test('should broadcast changes when synced', async () => {
      const changes = [
        { type: 'message', data: { content: 'Test' } }
      ];

      await syncService.broadcastChanges({
        userId: 1,
        excludeDevice: 'device-123',
        changes
      });

      expect(mockPubSub.publish).toHaveBeenCalledWith(
        'sync:changes',
        expect.objectContaining({
          userId: 1,
          changes
        })
      );
    });
  });

  describe('WebSocket Real-time Sync', () => {
    test('should handle WebSocket connections', () => {
      const mockClient = {
        on: jest.fn(),
        send: jest.fn(),
        deviceId: 'device-123'
      };

      syncService.handleWebSocketConnection(mockClient);

      expect(mockClient.on).toHaveBeenCalledWith('message', expect.any(Function));
      expect(mockClient.on).toHaveBeenCalledWith('close', expect.any(Function));
    });

    test('should sync via WebSocket', async () => {
      const mockClient = {
        send: jest.fn(),
        readyState: WebSocket.OPEN
      };

      mockWsServer.clients.add(mockClient);

      await syncService.syncToDevice({
        deviceId: 'device-123',
        changes: [{ type: 'message', data: {} }]
      });

      expect(mockClient.send).toHaveBeenCalledWith(
        expect.stringContaining('"type":"sync"')
      );
    });
  });
});

describe('Sync Routes Tests', () => {
  const authToken = 'Bearer test-jwt-token';

  describe('POST /sync/device', () => {
    test('should register device', async () => {
      const response = await request(app)
        .post('/api/sync/device')
        .set('Authorization', authToken)
        .send({
          deviceId: 'new-device',
          deviceName: 'iPhone 15',
          platform: 'ios',
          pushToken: 'token-123'
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('deviceId');
      expect(response.body).toHaveProperty('syncToken');
    });

    test('should update existing device', async () => {
      const response = await request(app)
        .put('/api/sync/device/device-123')
        .set('Authorization', authToken)
        .send({
          pushToken: 'new-token'
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('updated', true);
    });
  });

  describe('GET /sync/changes', () => {
    test('should get changes since timestamp', async () => {
      const response = await request(app)
        .get('/api/sync/changes')
        .query({
          deviceId: 'device-123',
          since: '2024-01-01T00:00:00Z'
        })
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('changes');
      expect(response.body).toHaveProperty('lastSync');
      expect(response.body).toHaveProperty('hasMore');
    });

    test('should paginate large change sets', async () => {
      const response = await request(app)
        .get('/api/sync/changes')
        .query({
          deviceId: 'device-123',
          since: '2024-01-01T00:00:00Z',
          limit: 50
        })
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body.changes.length).toBeLessThanOrEqual(50);
    });
  });

  describe('POST /sync/read', () => {
    test('should mark messages as read', async () => {
      const response = await request(app)
        .post('/api/sync/read')
        .set('Authorization', authToken)
        .send({
          deviceId: 'device-123',
          messageIds: [1, 2, 3],
          conversationId: 100
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('synced', true);
    });
  });

  describe('GET /sync/status', () => {
    test('should get sync status', async () => {
      const response = await request(app)
        .get('/api/sync/status')
        .query({ deviceId: 'device-123' })
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('deviceId');
      expect(response.body).toHaveProperty('lastSync');
      expect(response.body).toHaveProperty('pendingChanges');
      expect(response.body).toHaveProperty('connected');
    });
  });

  describe('Simulations', () => {
    test('should handle offline device reconnection', async () => {
      // Device goes offline
      await request(app)
        .post('/api/sync/offline')
        .set('Authorization', authToken)
        .send({ deviceId: 'device-123' });

      // Queue some changes
      await request(app)
        .post('/api/messages')
        .set('Authorization', authToken)
        .send({ content: 'Sent while offline' });

      // Device comes back online
      const response = await request(app)
        .get('/api/sync/changes')
        .query({
          deviceId: 'device-123',
          since: '2024-01-01T00:00:00Z'
        })
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body.changes).toContainEqual(
        expect.objectContaining({
          data: expect.objectContaining({
            content: 'Sent while offline'
          })
        })
      );
    });

    test('should handle network failures gracefully', async () => {
      // Simulate network timeout
      jest.spyOn(app.locals.syncService, 'getChangesSince')
        .mockRejectedValueOnce(new Error('ETIMEDOUT'));

      const response = await request(app)
        .get('/api/sync/changes')
        .query({ deviceId: 'device-123' })
        .set('Authorization', authToken);

      expect(response.status).toBe(503);
      expect(response.body.error).toContain('Service temporarily unavailable');
    });

    test('should handle concurrent syncs', async () => {
      const syncs = Array(10).fill(null).map((_, i) =>
        request(app)
          .get('/api/sync/changes')
          .query({
            deviceId: `device-${i}`,
            since: '2024-01-01T00:00:00Z'
          })
          .set('Authorization', authToken)
      );

      const results = await Promise.all(syncs);
      const failures = results.filter(r => r.status !== 200);

      expect(failures).toHaveLength(0);
    });
  });
});