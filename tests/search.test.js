const request = require('supertest');
const { Pool } = require('pg');
const Redis = require('redis-mock');
const SearchService = require('../services/search-service');
const app = require('../app');
const jwt = require('jsonwebtoken');

// Mock dependencies
jest.mock('pg');
jest.mock('redis');
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    req.user = { id: 1, email: 'test@example.com' };
    next();
  }
}));

describe('Search Service Tests', () => {
  let searchService;
  let mockPool;
  let mockRedis;
  let mockQuery;

  beforeEach(() => {
    // Setup mock database
    mockQuery = jest.fn();
    mockPool = {
      query: mockQuery,
      connect: jest.fn().mockResolvedValue({
        query: mockQuery,
        release: jest.fn()
      })
    };
    Pool.mockReturnValue(mockPool);

    // Setup mock Redis
    mockRedis = new Redis();
    searchService = new SearchService(mockPool, mockRedis);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Full-text Search', () => {
    test('should search with valid query', async () => {
      const mockResults = {
        rows: [
          { id: 1, content: 'Hello world', sender: 'user1', created_at: new Date() },
          { id: 2, content: 'Hello universe', sender: 'user2', created_at: new Date() }
        ]
      };
      mockQuery.mockResolvedValueOnce(mockResults);

      const results = await searchService.search({
        query: 'hello',
        userId: 1
      });

      expect(results).toHaveLength(2);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('to_tsquery'),
        expect.arrayContaining(['hello:*', 1])
      );
    });

    test('should handle empty query', async () => {
      await expect(searchService.search({
        query: '',
        userId: 1
      })).rejects.toThrow('Query is required');
    });

    test('should escape special characters', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      
      await searchService.search({
        query: "test's & special! chars@",
        userId: 1
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['test\'s:* & special:* & chars:*', 1])
      );
    });
  });

  describe('Filters', () => {
    test('should filter by sender', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1,
        filters: { sender: 'john@example.com' }
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('AND m.sender = $'),
        expect.arrayContaining(['john@example.com'])
      );
    });

    test('should filter by date range', async () => {
      const startDate = '2024-01-01';
      const endDate = '2024-01-31';
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1,
        filters: { startDate, endDate }
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('AND m.created_at BETWEEN'),
        expect.arrayContaining([startDate, endDate])
      );
    });

    test('should filter by conversation', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1,
        filters: { conversationId: 123 }
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('AND m.conversation_id = $'),
        expect.arrayContaining([123])
      );
    });

    test('should filter by unread status', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1,
        filters: { unread: true }
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('AND m.is_read = false'),
        expect.any(Array)
      );
    });

    test('should combine multiple filters', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1,
        filters: {
          sender: 'john@example.com',
          startDate: '2024-01-01',
          unread: true
        }
      });

      const query = mockQuery.mock.calls[0][0];
      expect(query).toContain('AND m.sender = $');
      expect(query).toContain('AND m.created_at >=');
      expect(query).toContain('AND m.is_read = false');
    });
  });

  describe('Pagination', () => {
    test('should paginate results', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: Array(10).fill({ id: 1, content: 'test' })
      });

      await searchService.search({
        query: 'test',
        userId: 1,
        limit: 10,
        offset: 20
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('LIMIT $'),
        expect.arrayContaining([10, 20])
      );
    });

    test('should handle edge cases', async () => {
      // Test negative offset
      await expect(searchService.search({
        query: 'test',
        userId: 1,
        offset: -1
      })).rejects.toThrow('Invalid pagination parameters');

      // Test excessive limit
      mockQuery.mockResolvedValueOnce({ rows: [] });
      await searchService.search({
        query: 'test',
        userId: 1,
        limit: 1000
      });

      // Should cap at 100
      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([100])
      );
    });
  });

  describe('Caching', () => {
    test('should return cached results on cache hit', async () => {
      const cachedData = JSON.stringify([{ id: 1, content: 'cached' }]);
      jest.spyOn(mockRedis, 'get').mockImplementation((key, cb) => cb(null, cachedData));

      const results = await searchService.search({
        query: 'test',
        userId: 1
      });

      expect(results).toEqual([{ id: 1, content: 'cached' }]);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    test('should query database on cache miss', async () => {
      jest.spyOn(mockRedis, 'get').mockImplementation((key, cb) => cb(null, null));
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 1, content: 'fresh' }] });

      const results = await searchService.search({
        query: 'test',
        userId: 1
      });

      expect(results).toEqual([{ id: 1, content: 'fresh' }]);
      expect(mockQuery).toHaveBeenCalled();
    });

    test('should respect cache TTL', async () => {
      jest.spyOn(mockRedis, 'get').mockImplementation((key, cb) => cb(null, null));
      const setSpy = jest.spyOn(mockRedis, 'setex');
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await searchService.search({
        query: 'test',
        userId: 1
      });

      expect(setSpy).toHaveBeenCalledWith(
        expect.any(String),
        300, // 5 minutes TTL
        expect.any(String)
      );
    });
  });

  describe('Error Handling', () => {
    test('should handle invalid filters', async () => {
      await expect(searchService.search({
        query: 'test',
        userId: 1,
        filters: { invalidFilter: 'value' }
      })).rejects.toThrow('Invalid filter: invalidFilter');
    });

    test('should handle database timeout', async () => {
      mockQuery.mockRejectedValueOnce(new Error('Query timeout'));

      await expect(searchService.search({
        query: 'test',
        userId: 1
      })).rejects.toThrow('Query timeout');
    });

    test('should handle no results gracefully', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const results = await searchService.search({
        query: 'nonexistent',
        userId: 1
      });

      expect(results).toEqual([]);
    });
  });
});

describe('Search Routes Tests', () => {
  const authToken = 'Bearer test-jwt-token';

  describe('POST /search', () => {
    test('should search with valid query', async () => {
      const response = await request(app)
        .post('/api/search')
        .set('Authorization', authToken)
        .send({
          query: 'test message',
          filters: { sender: 'john@example.com' },
          limit: 20,
          offset: 0
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('results');
      expect(response.body).toHaveProperty('total');
    });

    test('should validate query parameters', async () => {
      const response = await request(app)
        .post('/api/search')
        .set('Authorization', authToken)
        .send({
          query: '',
          filters: {}
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Query is required');
    });

    test('should handle pagination', async () => {
      const response = await request(app)
        .post('/api/search')
        .set('Authorization', authToken)
        .send({
          query: 'test',
          limit: 5,
          offset: 10
        });

      expect(response.status).toBe(200);
      expect(response.body.pagination).toEqual({
        limit: 5,
        offset: 10,
        hasMore: expect.any(Boolean)
      });
    });
  });

  describe('POST /search/saved', () => {
    test('should create saved search', async () => {
      const response = await request(app)
        .post('/api/search/saved')
        .set('Authorization', authToken)
        .send({
          name: 'My Search',
          query: 'important',
          filters: { unread: true }
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body.name).toBe('My Search');
    });

    test('should list saved searches', async () => {
      const response = await request(app)
        .get('/api/search/saved')
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should run saved search', async () => {
      const response = await request(app)
        .get('/api/search/saved/123/run')
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('results');
    });

    test('should delete saved search', async () => {
      const response = await request(app)
        .delete('/api/search/saved/123')
        .set('Authorization', authToken);

      expect(response.status).toBe(204);
    });
  });

  describe('GET /search/suggestions', () => {
    test('should return autocomplete suggestions', async () => {
      const response = await request(app)
        .get('/api/search/suggestions?q=hel')
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeLessThanOrEqual(10);
    });
  });

  describe('POST /search/index', () => {
    test('should rebuild search index', async () => {
      const response = await request(app)
        .post('/api/search/index/rebuild')
        .set('Authorization', authToken);

      expect(response.status).toBe(202);
      expect(response.body).toHaveProperty('status', 'rebuilding');
    });
  });

  describe('Performance Benchmarks', () => {
    test('should complete search within 200ms', async () => {
      const start = Date.now();
      
      await request(app)
        .post('/api/search')
        .set('Authorization', authToken)
        .send({ query: 'performance test' });

      const duration = Date.now() - start;
      expect(duration).toBeLessThan(200);
    });

    test('should handle 1000 concurrent searches', async () => {
      const searches = Array(1000).fill(null).map((_, i) => 
        request(app)
          .post('/api/search')
          .set('Authorization', authToken)
          .send({ query: `test ${i}` })
      );

      const results = await Promise.all(searches);
      const failures = results.filter(r => r.status !== 200);
      
      expect(failures.length).toBe(0);
    }, 30000); // 30 second timeout
  });
});