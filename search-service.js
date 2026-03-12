const pool = require('./database');
const NodeCache = require('node-cache');

// Initialize cache with 1-hour TTL
const searchCache = new NodeCache({ stdTTL: 3600 });

class SearchService {
  /**
   * Perform full-text search on messages with optional filters
   * @param {Object} params - Search parameters
   * @param {string} params.query - Search query text
   * @param {Object} params.filters - Optional filters
   * @param {string} params.filters.sender - Filter by sender (partial match)
   * @param {Date} params.filters.dateFrom - Start date filter
   * @param {Date} params.filters.dateTo - End date filter
   * @param {string} params.filters.conversationId - Filter by conversation
   * @param {boolean} params.filters.unread - Filter unread messages only
   * @param {number} params.limit - Results per page (default 20)
   * @param {number} params.offset - Pagination offset (default 0)
   * @param {string} params.userId - User ID for access control
   * @returns {Promise<Object>} Search results with pagination info
   */
  async search(params) {
    const {
      query = '',
      filters = {},
      limit = 20,
      offset = 0,
      userId
    } = params;

    try {
      // Check cache first
      const cacheKey = this._generateCacheKey(params);
      const cachedResult = searchCache.get(cacheKey);
      if (cachedResult) {
        return cachedResult;
      }

      // Build the search query
      let searchQuery = `
        SELECT 
          m.id as "messageId",
          m.content,
          m.sender_id as "senderId",
          u.username as sender,
          m.created_at as timestamp,
          m.conversation_id as "conversationId",
          m.is_read as "isRead",
          ts_rank_cd(m.search_vector, websearch_to_tsquery('english', $1)) as relevance
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.user_id = $2
      `;

      const queryParams = [query || '', userId];
      let paramIndex = 3;

      // Apply search query if provided
      if (query && query.trim() !== '') {
        searchQuery += ` AND m.search_vector @@ websearch_to_tsquery('english', $1)`;
      }

      // Apply filters
      if (filters.sender) {
        searchQuery += ` AND u.username ILIKE $${paramIndex}`;
        queryParams.push(`%${filters.sender}%`);
        paramIndex++;
      }

      if (filters.dateFrom) {
        searchQuery += ` AND m.created_at >= $${paramIndex}`;
        queryParams.push(filters.dateFrom);
        paramIndex++;
      }

      if (filters.dateTo) {
        searchQuery += ` AND m.created_at <= $${paramIndex}`;
        queryParams.push(filters.dateTo);
        paramIndex++;
      }

      if (filters.conversationId) {
        searchQuery += ` AND m.conversation_id = $${paramIndex}`;
        queryParams.push(filters.conversationId);
        paramIndex++;
      }

      if (filters.unread === true) {
        searchQuery += ` AND m.is_read = false`;
      }

      // Add ordering and pagination
      searchQuery += `
        ORDER BY relevance DESC, m.created_at DESC
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
      `;
      queryParams.push(limit, offset);

      // Execute search query
      const searchResults = await pool.query(searchQuery, queryParams);

      // Get total count for pagination
      let countQuery = `
        SELECT COUNT(*) as total
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.user_id = $1
      `;
      const countParams = [userId];
      let countParamIndex = 2;

      if (query && query.trim() !== '') {
        countQuery += ` AND m.search_vector @@ websearch_to_tsquery('english', $${countParamIndex})`;
        countParams.push(query);
        countParamIndex++;
      }

      // Apply same filters to count query
      if (filters.sender) {
        countQuery += ` AND u.username ILIKE $${countParamIndex}`;
        countParams.push(`%${filters.sender}%`);
        countParamIndex++;
      }

      if (filters.dateFrom) {
        countQuery += ` AND m.created_at >= $${countParamIndex}`;
        countParams.push(filters.dateFrom);
        countParamIndex++;
      }

      if (filters.dateTo) {
        countQuery += ` AND m.created_at <= $${countParamIndex}`;
        countParams.push(filters.dateTo);
        countParamIndex++;
      }

      if (filters.conversationId) {
        countQuery += ` AND m.conversation_id = $${countParamIndex}`;
        countParams.push(filters.conversationId);
        countParamIndex++;
      }

      if (filters.unread === true) {
        countQuery += ` AND m.is_read = false`;
      }

      const countResult = await pool.query(countQuery, countParams);
      const total = parseInt(countResult.rows[0].total, 10);

      const result = {
        results: searchResults.rows.map(row => ({
          messageId: row.messageId,
          content: row.content,
          sender: row.sender,
          timestamp: row.timestamp,
          conversationId: row.conversationId,
          isRead: row.isRead,
          relevance: row.relevance
        })),
        total,
        limit,
        offset,
        nextOffset: offset + limit < total ? offset + limit : null
      };

      // Cache the result
      searchCache.set(cacheKey, result);

      return result;
    } catch (error) {
      console.error('Search error:', error);
      throw new Error(`Search failed: ${error.message}`);
    }
  }

  /**
   * Filter messages based on multiple criteria
   * @param {Object} filters - Filter criteria
   * @param {string} userId - User ID for access control
   * @returns {Promise<Array>} Filtered messages
   */
  async filter(filters, userId) {
    try {
      return await this.search({
        query: '',
        filters,
        userId,
        limit: 100,
        offset: 0
      });
    } catch (error) {
      console.error('Filter error:', error);
      throw new Error(`Filter failed: ${error.message}`);
    }
  }

  /**
   * Create or update search indexes
   * @returns {Promise<Object>} Index creation result
   */
  async index() {
    try {
      const startTime = Date.now();
      
      // Create search vector column if it doesn't exist
      await pool.query(`
        ALTER TABLE messages 
        ADD COLUMN IF NOT EXISTS search_vector tsvector
      `);

      // Update all search vectors
      const updateResult = await pool.query(`
        UPDATE messages 
        SET search_vector = to_tsvector('english', content)
        WHERE search_vector IS NULL
      `);

      // Create GIN index for full-text search if it doesn't exist
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_search 
        ON messages USING GIN (search_vector)
      `);

      // Run VACUUM ANALYZE for optimization
      await pool.query('VACUUM ANALYZE messages');

      const duration = ((Date.now() - startTime) / 1000).toFixed(1);
      const indexed = updateResult.rowCount;

      return {
        indexed,
        duration: `${duration}s`,
        status: 'success'
      };
    } catch (error) {
      console.error('Index creation error:', error);
      throw new Error(`Index creation failed: ${error.message}`);
    }
  }

  /**
   * Clear search cache
   * @param {string} userId - Optional user ID to clear specific user's cache
   * @returns {Object} Clear result
   */
  async clear(userId = null) {
    try {
      if (userId) {
        // Clear cache entries for specific user
        const keys = searchCache.keys();
        let cleared = 0;
        
        keys.forEach(key => {
          if (key.includes(userId)) {
            searchCache.del(key);
            cleared++;
          }
        });

        return { 
          cleared, 
          message: `Cleared ${cleared} cache entries for user`
        };
      } else {
        // Clear all cache
        searchCache.flushAll();
        return { 
          cleared: 'all', 
          message: 'All search cache cleared'
        };
      }
    } catch (error) {
      console.error('Cache clear error:', error);
      throw new Error(`Cache clear failed: ${error.message}`);
    }
  }

  /**
   * Get search suggestions based on partial query
   * @param {string} partialQuery - Partial search query
   * @param {string} userId - User ID for access control
   * @returns {Promise<Array>} Array of suggestions
   */
  async getSuggestions(partialQuery, userId) {
    try {
      if (!partialQuery || partialQuery.trim().length < 2) {
        return [];
      }

      // Get common search terms from recent searches
      const result = await pool.query(`
        SELECT DISTINCT 
          substring(content from 1 for 50) as suggestion,
          COUNT(*) as frequency
        FROM messages
        WHERE user_id = $1
          AND content ILIKE $2
          AND created_at > NOW() - INTERVAL '30 days'
        GROUP BY suggestion
        ORDER BY frequency DESC
        LIMIT 10
      `, [userId, `%${partialQuery}%`]);

      return result.rows.map(row => row.suggestion);
    } catch (error) {
      console.error('Suggestions error:', error);
      return [];
    }
  }

  /**
   * Generate cache key from search parameters
   * @private
   */
  _generateCacheKey(params) {
    const { query = '', filters = {}, limit = 20, offset = 0, userId } = params;
    const filterString = Object.entries(filters)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}:${value}`)
      .join('|');
    
    return `search:${userId}:${query}:${filterString}:${limit}:${offset}`;
  }
}

module.exports = new SearchService();