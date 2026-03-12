const pool = require('./database');

/**
 * Saved Searches Schema and Migration
 * Handles database schema for persistent saved searches
 */
class SavedSearchesSchema {
  /**
   * Create saved_searches table and related indexes
   * @returns {Promise<Object>} Migration result
   */
  async up() {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Create saved_searches table
      await client.query(`
        CREATE TABLE IF NOT EXISTS saved_searches (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name VARCHAR(50) NOT NULL,
          query TEXT,
          filters JSONB DEFAULT '{}',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          last_used_at TIMESTAMP WITH TIME ZONE,
          use_count INTEGER DEFAULT 0,
          
          CONSTRAINT saved_searches_name_length CHECK (char_length(name) <= 50),
          CONSTRAINT saved_searches_name_not_empty CHECK (trim(name) != '')
        );
      `);

      // Create index for user's searches ordered by creation date
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_saved_searches_user_created 
        ON saved_searches (user_id, created_at DESC);
      `);

      // Create index for popular searches
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_saved_searches_use_count 
        ON saved_searches (use_count DESC);
      `);

      // Create index for filters (JSONB GIN index for efficient queries)
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_saved_searches_filters 
        ON saved_searches USING GIN (filters);
      `);

      // Create function to enforce max saved searches per user
      await client.query(`
        CREATE OR REPLACE FUNCTION check_max_saved_searches() 
        RETURNS trigger AS $$
        DECLARE
          search_count INTEGER;
        BEGIN
          SELECT COUNT(*) INTO search_count
          FROM saved_searches
          WHERE user_id = NEW.user_id;
          
          IF search_count >= 20 THEN
            RAISE EXCEPTION 'Maximum saved searches limit reached (20 per user)';
          END IF;
          
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
      `);

      // Create trigger to enforce max saved searches constraint
      await client.query(`
        CREATE TRIGGER enforce_max_saved_searches
        BEFORE INSERT ON saved_searches
        FOR EACH ROW
        EXECUTE FUNCTION check_max_saved_searches();
      `);

      await client.query('COMMIT');

      return {
        status: 'success',
        message: 'Saved searches schema created successfully'
      };
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Schema creation error:', error);
      throw new Error(`Failed to create saved searches schema: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Drop saved_searches table and related objects
   * @returns {Promise<Object>} Migration result
   */
  async down() {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Drop trigger
      await client.query(`
        DROP TRIGGER IF EXISTS enforce_max_saved_searches ON saved_searches;
      `);

      // Drop function
      await client.query(`
        DROP FUNCTION IF EXISTS check_max_saved_searches();
      `);

      // Drop indexes
      await client.query(`
        DROP INDEX IF EXISTS idx_saved_searches_user_created;
        DROP INDEX IF EXISTS idx_saved_searches_use_count;
        DROP INDEX IF EXISTS idx_saved_searches_filters;
      `);

      // Drop table
      await client.query(`
        DROP TABLE IF EXISTS saved_searches;
      `);

      await client.query('COMMIT');

      return {
        status: 'success',
        message: 'Saved searches schema removed successfully'
      };
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Schema removal error:', error);
      throw new Error(`Failed to remove saved searches schema: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Validate saved search data before insertion
   * @param {Object} searchData - Search data to validate
   * @returns {Object} Validation result
   */
  validateSavedSearch(searchData) {
    const errors = [];

    // Validate name
    if (!searchData.name || searchData.name.trim().length === 0) {
      errors.push('Search name is required');
    } else if (searchData.name.length > 50) {
      errors.push('Search name must be 50 characters or less');
    }

    // Validate query and filters
    if (!searchData.query && (!searchData.filters || Object.keys(searchData.filters).length === 0)) {
      errors.push('Either query or filters must be provided');
    }

    // Validate filters if provided
    if (searchData.filters) {
      const validFilterKeys = ['sender', 'dateFrom', 'dateTo', 'conversationId', 'unread'];
      const invalidKeys = Object.keys(searchData.filters).filter(key => !validFilterKeys.includes(key));
      
      if (invalidKeys.length > 0) {
        errors.push(`Invalid filter keys: ${invalidKeys.join(', ')}`);
      }

      // Validate date formats
      if (searchData.filters.dateFrom && isNaN(Date.parse(searchData.filters.dateFrom))) {
        errors.push('Invalid dateFrom format');
      }
      if (searchData.filters.dateTo && isNaN(Date.parse(searchData.filters.dateTo))) {
        errors.push('Invalid dateTo format');
      }

      // Validate unread filter
      if (searchData.filters.unread !== undefined && typeof searchData.filters.unread !== 'boolean') {
        errors.push('Unread filter must be boolean');
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

// Export singleton instance
module.exports = new SavedSearchesSchema();

// Also need to create the saved-searches-service.js that was referenced in routes
const savedSearchesService = {
  async create({ userId, name, query, filters }) {
    const validation = module.exports.validateSavedSearch({ name, query, filters });
    if (!validation.valid) {
      throw new Error(validation.errors.join(', '));
    }

    const client = await pool.connect();
    try {
      const result = await client.query(`
        INSERT INTO saved_searches (user_id, name, query, filters)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      `, [userId, name.trim(), query || '', filters || {}]);

      return result.rows[0];
    } catch (error) {
      if (error.message.includes('Maximum saved searches')) {
        throw error;
      }
      throw new Error(`Failed to create saved search: ${error.message}`);
    } finally {
      client.release();
    }
  },

  async list(userId) {
    const result = await pool.query(`
      SELECT * FROM saved_searches
      WHERE user_id = $1
      ORDER BY created_at DESC
    `, [userId]);

    return result.rows;
  },

  async get(searchId, userId) {
    const result = await pool.query(`
      SELECT * FROM saved_searches
      WHERE id = $1 AND user_id = $2
    `, [searchId, userId]);

    return result.rows[0] || null;
  },

  async updateUsage(searchId) {
    await pool.query(`
      UPDATE saved_searches
      SET last_used_at = CURRENT_TIMESTAMP,
          use_count = use_count + 1
      WHERE id = $1
    `, [searchId]);
  },

  async delete(searchId, userId) {
    const result = await pool.query(`
      DELETE FROM saved_searches
      WHERE id = $1 AND user_id = $2
    `, [searchId, userId]);

    return result.rowCount > 0;
  }
};

// Export the service as well for use in routes
module.exports.savedSearchesService = savedSearchesService;