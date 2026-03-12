const pool = require('./database');

/**
 * Search Index Management Module
 * Handles PostgreSQL FTS index creation, maintenance, and optimization
 */
class SearchIndex {
  /**
   * Create all necessary indexes for search functionality
   * @returns {Promise<Object>} Migration result
   */
  async up() {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Add search_vector column to messages table if not exists
      await client.query(`
        ALTER TABLE messages 
        ADD COLUMN IF NOT EXISTS search_vector tsvector
      `);

      // Create trigger function for auto-updating search vectors
      await client.query(`
        CREATE OR REPLACE FUNCTION messages_search_trigger() RETURNS trigger AS $$
        BEGIN
          NEW.search_vector := to_tsvector('english', NEW.content);
          RETURN NEW;
        END
        $$ LANGUAGE plpgsql;
      `);

      // Create trigger to auto-update search vector on insert/update
      await client.query(`
        DROP TRIGGER IF EXISTS messages_search_update ON messages;
        
        CREATE TRIGGER messages_search_update
        BEFORE INSERT OR UPDATE OF content ON messages
        FOR EACH ROW
        EXECUTE FUNCTION messages_search_trigger();
      `);

      // Create GIN index for full-text search
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_search 
        ON messages USING GIN (search_vector);
      `);

      // Create index on sender_id for sender filtering
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_sender 
        ON messages (sender_id);
      `);

      // Create index on created_at for date range queries
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_timestamp 
        ON messages (created_at DESC);
      `);

      // Create index on conversation_id for conversation filtering
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_conversation 
        ON messages (conversation_id);
      `);

      // Create composite index for common filter combinations
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_user_created 
        ON messages (user_id, created_at DESC);
      `);

      // Create index for unread messages
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_messages_unread 
        ON messages (user_id, is_read) 
        WHERE is_read = false;
      `);

      // Update existing messages to populate search vectors
      const updateResult = await client.query(`
        UPDATE messages 
        SET search_vector = to_tsvector('english', content)
        WHERE search_vector IS NULL;
      `);

      await client.query('COMMIT');

      return {
        status: 'success',
        message: 'Search indexes created successfully',
        updated: updateResult.rowCount
      };
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Index creation error:', error);
      throw new Error(`Failed to create indexes: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Remove all search-related indexes and columns
   * @returns {Promise<Object>} Migration result
   */
  async down() {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Drop triggers
      await client.query(`
        DROP TRIGGER IF EXISTS messages_search_update ON messages;
      `);

      // Drop trigger function
      await client.query(`
        DROP FUNCTION IF EXISTS messages_search_trigger();
      `);

      // Drop indexes
      await client.query(`
        DROP INDEX IF EXISTS idx_messages_search;
        DROP INDEX IF EXISTS idx_messages_sender;
        DROP INDEX IF EXISTS idx_messages_timestamp;
        DROP INDEX IF EXISTS idx_messages_conversation;
        DROP INDEX IF EXISTS idx_messages_user_created;
        DROP INDEX IF EXISTS idx_messages_unread;
      `);

      // Drop search vector column
      await client.query(`
        ALTER TABLE messages 
        DROP COLUMN IF EXISTS search_vector;
      `);

      await client.query('COMMIT');

      return {
        status: 'success',
        message: 'Search indexes removed successfully'
      };
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Index removal error:', error);
      throw new Error(`Failed to remove indexes: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Perform maintenance on search indexes
   * Should be run periodically (e.g., weekly) for optimal performance
   * @returns {Promise<Object>} Maintenance result
   */
  async maintain() {
    const client = await pool.connect();
    
    try {
      const startTime = Date.now();
      
      // Reindex any NULL search vectors
      const reindexResult = await client.query(`
        UPDATE messages 
        SET search_vector = to_tsvector('english', content)
        WHERE search_vector IS NULL;
      `);

      // Run VACUUM ANALYZE on messages table
      await client.query('VACUUM ANALYZE messages;');

      // Rebuild indexes if fragmented (PostgreSQL specific)
      await client.query('REINDEX TABLE messages;');

      // Get index statistics
      const statsResult = await client.query(`
        SELECT 
          schemaname,
          tablename,
          indexname,
          pg_size_pretty(pg_relation_size(indexrelid)) as index_size,
          idx_scan as index_scans
        FROM pg_stat_user_indexes
        WHERE tablename = 'messages'
        ORDER BY indexname;
      `);

      const duration = ((Date.now() - startTime) / 1000).toFixed(2);

      return {
        status: 'success',
        duration: `${duration}s`,
        reindexed: reindexResult.rowCount,
        indexes: statsResult.rows
      };
    } catch (error) {
      console.error('Index maintenance error:', error);
      throw new Error(`Failed to maintain indexes: ${error.message}`);
    } finally {
      client.release();
    }
  }

  /**
   * Monitor query performance and suggest optimizations
   * @returns {Promise<Object>} Performance analysis
   */
  async analyze() {
    const client = await pool.connect();
    
    try {
      // Get slow queries related to messages table
      const slowQueries = await client.query(`
        SELECT 
          query,
          calls,
          mean_exec_time::numeric(10,2) as avg_ms,
          max_exec_time::numeric(10,2) as max_ms
        FROM pg_stat_statements
        WHERE query LIKE '%messages%'
          AND query NOT LIKE '%pg_stat%'
          AND mean_exec_time > 100
        ORDER BY mean_exec_time DESC
        LIMIT 10;
      `);

      // Get missing index suggestions
      const missingIndexes = await client.query(`
        SELECT 
          schemaname,
          tablename,
          attname as column_name,
          n_distinct,
          correlation
        FROM pg_stats
        WHERE tablename = 'messages'
          AND n_distinct > 100
          AND correlation < 0.1
        ORDER BY n_distinct DESC;
      `);

      // Check index usage
      const indexUsage = await client.query(`
        SELECT 
          indexrelname as index_name,
          idx_scan as times_used,
          pg_size_pretty(pg_relation_size(indexrelid)) as size,
          CASE 
            WHEN idx_scan = 0 THEN 'UNUSED'
            WHEN idx_scan < 100 THEN 'RARELY USED'
            ELSE 'ACTIVE'
          END as status
        FROM pg_stat_user_indexes
        WHERE schemaname = 'public'
          AND tablename = 'messages'
        ORDER BY idx_scan;
      `);

      return {
        slowQueries: slowQueries.rows,
        missingIndexSuggestions: missingIndexes.rows,
        indexUsage: indexUsage.rows
      };
    } catch (error) {
      console.error('Performance analysis error:', error);
      throw new Error(`Failed to analyze performance: ${error.message}`);
    } finally {
      client.release();
    }
  }
}

module.exports = new SearchIndex();