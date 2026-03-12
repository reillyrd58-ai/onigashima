const { Client } = require('pg');

/**
 * Database schema for backup system
 * Includes backups table, indexes, and maintenance functions
 */
class BackupDatabaseSchema {
  constructor(connectionString) {
    this.connectionString = connectionString || process.env.DATABASE_URL;
  }

  /**
   * Apply all backup-related migrations
   */
  async up() {
    const client = new Client({ connectionString: this.connectionString });

    try {
      await client.connect();
      
      console.log('Applying backup schema migrations...');

      // Start transaction
      await client.query('BEGIN');

      // Create backup_type enum if it doesn't exist
      await client.query(`
        DO $$ BEGIN
          CREATE TYPE backup_type_enum AS ENUM ('full', 'incremental', 'manual');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `);

      // Create backups table
      await client.query(`
        CREATE TABLE IF NOT EXISTS backups (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          backup_data BYTEA NOT NULL,
          size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
          compressed_size INTEGER NOT NULL CHECK (compressed_size > 0),
          backup_type backup_type_enum NOT NULL DEFAULT 'manual',
          encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM',
          compression_type VARCHAR(50) NOT NULL DEFAULT 'gzip',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
          deleted_at TIMESTAMP WITH TIME ZONE,
          metadata JSONB DEFAULT '{}'::jsonb,
          CONSTRAINT valid_compression CHECK (compressed_size <= size_bytes),
          CONSTRAINT valid_metadata CHECK (jsonb_typeof(metadata) = 'object')
        );
      `);

      // Create indexes for performance
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_backups_device_created 
        ON backups(device_id, created_at DESC) 
        WHERE deleted_at IS NULL;
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_backups_expires 
        ON backups(expires_at) 
        WHERE deleted_at IS NULL;
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_backups_type 
        ON backups(backup_type) 
        WHERE deleted_at IS NULL;
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_backups_deleted 
        ON backups(deleted_at) 
        WHERE deleted_at IS NOT NULL;
      `);

      // Create backup statistics view
      await client.query(`
        CREATE OR REPLACE VIEW backup_statistics AS
        SELECT 
          device_id,
          COUNT(*) as total_backups,
          COUNT(*) FILTER (WHERE deleted_at IS NULL) as active_backups,
          COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) as deleted_backups,
          SUM(size_bytes) FILTER (WHERE deleted_at IS NULL) as total_size_bytes,
          SUM(compressed_size) FILTER (WHERE deleted_at IS NULL) as total_compressed_size,
          AVG(size_bytes) FILTER (WHERE deleted_at IS NULL) as avg_backup_size,
          AVG((size_bytes - compressed_size)::float / size_bytes * 100) FILTER (WHERE deleted_at IS NULL) as avg_compression_ratio,
          MAX(created_at) FILTER (WHERE deleted_at IS NULL) as latest_backup,
          MIN(created_at) FILTER (WHERE deleted_at IS NULL) as oldest_backup
        FROM backups
        GROUP BY device_id;
      `);

      // Create function to calculate backup retention
      await client.query(`
        CREATE OR REPLACE FUNCTION calculate_backup_retention(device_uuid UUID)
        RETURNS TABLE(
          retention_days INTEGER,
          backups_to_expire INTEGER,
          next_expiry_date TIMESTAMP WITH TIME ZONE
        ) AS $$
        BEGIN
          RETURN QUERY
          SELECT 
            30 as retention_days,
            COUNT(*)::INTEGER as backups_to_expire,
            MIN(expires_at) as next_expiry_date
          FROM backups
          WHERE device_id = device_uuid
            AND deleted_at IS NULL
            AND expires_at <= CURRENT_TIMESTAMP + INTERVAL '7 days';
        END;
        $$ LANGUAGE plpgsql;
      `);

      // Create cleanup function for expired backups
      await client.query(`
        CREATE OR REPLACE FUNCTION cleanup_expired_backups()
        RETURNS TABLE(
          cleaned_count INTEGER,
          freed_space_bytes BIGINT
        ) AS $$
        DECLARE
          cleaned INTEGER;
          freed_space BIGINT;
        BEGIN
          WITH deleted AS (
            UPDATE backups
            SET deleted_at = CURRENT_TIMESTAMP
            WHERE expires_at < CURRENT_TIMESTAMP
              AND deleted_at IS NULL
            RETURNING size_bytes
          )
          SELECT 
            COUNT(*)::INTEGER,
            COALESCE(SUM(size_bytes), 0)::BIGINT
          INTO cleaned, freed_space
          FROM deleted;

          RETURN QUERY SELECT cleaned, freed_space;
        END;
        $$ LANGUAGE plpgsql;
      `);

      // Create trigger to validate backup data before insert
      await client.query(`
        CREATE OR REPLACE FUNCTION validate_backup_data()
        RETURNS TRIGGER AS $$
        BEGIN
          -- Ensure backup_data is not empty
          IF LENGTH(NEW.backup_data) = 0 THEN
            RAISE EXCEPTION 'Backup data cannot be empty';
          END IF;

          -- Ensure metadata contains required fields
          IF NEW.metadata IS NOT NULL THEN
            IF NOT (NEW.metadata ? 'checksum') THEN
              RAISE EXCEPTION 'Backup metadata must contain checksum';
            END IF;
          END IF;

          -- Ensure expires_at is in the future
          IF NEW.expires_at <= NEW.created_at THEN
            RAISE EXCEPTION 'Expiry date must be after creation date';
          END IF;

          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
      `);

      await client.query(`
        DROP TRIGGER IF EXISTS validate_backup_before_insert ON backups;
        CREATE TRIGGER validate_backup_before_insert
        BEFORE INSERT ON backups
        FOR EACH ROW
        EXECUTE FUNCTION validate_backup_data();
      `);

      // Create maintenance job scheduler table
      await client.query(`
        CREATE TABLE IF NOT EXISTS backup_maintenance_log (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          job_type VARCHAR(50) NOT NULL,
          started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          completed_at TIMESTAMP WITH TIME ZONE,
          records_processed INTEGER DEFAULT 0,
          bytes_freed BIGINT DEFAULT 0,
          status VARCHAR(20) DEFAULT 'running',
          error_message TEXT,
          metadata JSONB DEFAULT '{}'::jsonb
        );
      `);

      // Add comment documentation
      await client.query(`
        COMMENT ON TABLE backups IS 'Stores encrypted device backups with automatic expiration';
        COMMENT ON COLUMN backups.backup_data IS 'Encrypted and compressed backup data blob';
        COMMENT ON COLUMN backups.metadata IS 'JSON metadata including checksum, message count, etc';
        COMMENT ON COLUMN backups.expires_at IS 'Automatic expiration timestamp (default 30 days)';
      `);

      await client.query('COMMIT');
      console.log('Backup schema migrations completed successfully');

    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Failed to apply backup schema:', error);
      throw error;
    } finally {
      await client.end();
    }
  }

  /**
   * Rollback backup-related migrations
   */
  async down() {
    const client = new Client({ connectionString: this.connectionString });

    try {
      await client.connect();
      
      console.log('Rolling back backup schema migrations...');

      await client.query('BEGIN');

      // Drop tables and related objects
      await client.query('DROP TABLE IF EXISTS backup_maintenance_log CASCADE');
      await client.query('DROP TRIGGER IF EXISTS validate_backup_before_insert ON backups');
      await client.query('DROP FUNCTION IF EXISTS validate_backup_data() CASCADE');
      await client.query('DROP FUNCTION IF EXISTS cleanup_expired_backups() CASCADE');
      await client.query('DROP FUNCTION IF EXISTS calculate_backup_retention(UUID) CASCADE');
      await client.query('DROP VIEW IF EXISTS backup_statistics CASCADE');
      await client.query('DROP TABLE IF EXISTS backups CASCADE');
      await client.query('DROP TYPE IF EXISTS backup_type_enum CASCADE');

      await client.query('COMMIT');
      console.log('Backup schema rollback completed successfully');

    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Failed to rollback backup schema:', error);
      throw error;
    } finally {
      await client.end();
    }
  }

  /**
   * Run daily cleanup job
   */
  async runCleanupJob() {
    const client = new Client({ connectionString: this.connectionString });

    try {
      await client.connect();

      // Log job start
      const jobResult = await client.query(`
        INSERT INTO backup_maintenance_log (job_type, status)
        VALUES ('cleanup', 'running')
        RETURNING id
      `);

      const jobId = jobResult.rows[0].id;

      try {
        // Run cleanup
        const cleanupResult = await client.query('SELECT * FROM cleanup_expired_backups()');
        const { cleaned_count, freed_space_bytes } = cleanupResult.rows[0];

        // Update job log
        await client.query(`
          UPDATE backup_maintenance_log
          SET 
            completed_at = CURRENT_TIMESTAMP,
            status = 'completed',
            records_processed = $1,
            bytes_freed = $2,
            metadata = jsonb_build_object(
              'expired_backups_cleaned', $1,
              'space_freed_mb', ($2 / 1024 / 1024)::numeric(10,2)
            )
          WHERE id = $3
        `, [cleaned_count, freed_space_bytes, jobId]);

        console.log(`Cleanup job completed: ${cleaned_count} backups cleaned, ${freed_space_bytes} bytes freed`);

        return {
          jobId,
          cleanedCount: cleaned_count,
          freedSpaceBytes: freed_space_bytes
        };

      } catch (error) {
        // Log job failure
        await client.query(`
          UPDATE backup_maintenance_log
          SET 
            completed_at = CURRENT_TIMESTAMP,
            status = 'failed',
            error_message = $1
          WHERE id = $2
        `, [error.message, jobId]);

        throw error;
      }

    } finally {
      await client.end();
    }
  }
}

module.exports = BackupDatabaseSchema;