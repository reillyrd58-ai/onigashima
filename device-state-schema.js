/**
 * Device State Schema - PostgreSQL migrations for device sync tables
 * 
 * This module creates the necessary database tables for tracking device sync state
 * and read status across multiple devices (macOS and iOS).
 */

/**
 * Create device_state and device_reads tables with indexes
 * @param {Object} client - PostgreSQL client
 * @returns {Promise} Migration result
 */
async function up(client) {
  try {
    // Create ENUM types for device and status
    await client.query(`
      DO $$ BEGIN
        CREATE TYPE device_type AS ENUM ('macOS', 'iOS');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await client.query(`
      DO $$ BEGIN
        CREATE TYPE online_status AS ENUM ('online', 'offline', 'idle');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    // Create device_state table
    await client.query(`
      CREATE TABLE IF NOT EXISTS device_state (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        device_id UUID NOT NULL UNIQUE,
        device_type device_type NOT NULL,
        last_sync TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        last_read_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
        online_status online_status DEFAULT 'offline',
        sync_version INTEGER DEFAULT 1,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        
        -- Ensure unique device per user
        CONSTRAINT unique_user_device UNIQUE (user_id, device_id)
      );
    `);

    // Create device_reads table
    await client.query(`
      CREATE TABLE IF NOT EXISTS device_reads (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        device_id UUID NOT NULL REFERENCES device_state(device_id) ON DELETE CASCADE,
        message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        read_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        
        -- Prevent duplicate reads per device
        CONSTRAINT unique_device_message_read UNIQUE (device_id, message_id)
      );
    `);

    // Create indexes for device_state
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_state_user_device 
      ON device_state (user_id, device_id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_state_device_sync 
      ON device_state (device_id, last_sync DESC);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_state_online_status 
      ON device_state (online_status) 
      WHERE online_status = 'online';
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_state_sync_version 
      ON device_state (sync_version);
    `);

    // Create indexes for device_reads
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_reads_conversation_read 
      ON device_reads (conversation_id, read_at DESC);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_reads_device_message 
      ON device_reads (device_id, message_id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_reads_message 
      ON device_reads (message_id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_device_reads_read_at 
      ON device_reads (read_at DESC);
    `);

    // Create update trigger for updated_at
    await client.query(`
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await client.query(`
      CREATE TRIGGER update_device_state_updated_at 
      BEFORE UPDATE ON device_state
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `);

    // Add comments for documentation
    await client.query(`
      COMMENT ON TABLE device_state IS 
      'Tracks sync state for each device (macOS/iOS) per user';
    `);

    await client.query(`
      COMMENT ON TABLE device_reads IS 
      'Records which messages have been read on which devices';
    `);

    await client.query(`
      COMMENT ON COLUMN device_state.sync_version IS 
      'Incremented on each sync operation for conflict detection';
    `);

    await client.query(`
      COMMENT ON COLUMN device_state.online_status IS 
      'Current connection status of the device';
    `);

    console.log('Device sync tables created successfully');

  } catch (error) {
    console.error('Failed to create device sync tables:', error);
    throw error;
  }
}

/**
 * Drop device_state and device_reads tables
 * @param {Object} client - PostgreSQL client
 * @returns {Promise} Migration result
 */
async function down(client) {
  try {
    // Drop triggers first
    await client.query(`
      DROP TRIGGER IF EXISTS update_device_state_updated_at ON device_state;
    `);

    // Drop tables (CASCADE will drop dependent objects)
    await client.query(`
      DROP TABLE IF EXISTS device_reads CASCADE;
    `);

    await client.query(`
      DROP TABLE IF EXISTS device_state CASCADE;
    `);

    // Drop ENUM types
    await client.query(`
      DROP TYPE IF EXISTS online_status;
    `);

    await client.query(`
      DROP TYPE IF EXISTS device_type;
    `);

    // Drop functions
    await client.query(`
      DROP FUNCTION IF EXISTS update_updated_at_column();
    `);

    console.log('Device sync tables dropped successfully');

  } catch (error) {
    console.error('Failed to drop device sync tables:', error);
    throw error;
  }
}

/**
 * Check if migration has been applied
 * @param {Object} client - PostgreSQL client
 * @returns {Promise<boolean>} True if tables exist
 */
async function isApplied(client) {
  try {
    const result = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'device_state'
      ) AND EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'device_reads'
      ) as exists;
    `);

    return result.rows[0].exists;

  } catch (error) {
    console.error('Failed to check migration status:', error);
    return false;
  }
}

/**
 * Get migration info
 * @returns {Object} Migration metadata
 */
function getMigrationInfo() {
  return {
    name: 'create_device_sync_tables',
    version: '1.0.0',
    description: 'Create device_state and device_reads tables for multi-device sync',
    timestamp: new Date().toISOString()
  };
}

module.exports = {
  up,
  down,
  isApplied,
  getMigrationInfo
};