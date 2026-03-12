/**
 * message-encryption-schema.js
 * PostgreSQL schema definitions for end-to-end encryption
 * 
 * Tables:
 * - encryption_keys: User encryption keys with versioning
 * - encrypted_messages: Encrypted message content storage
 * - message_signatures: Message signature verification
 */

const db = require('./db'); // Assume database connection module exists

/**
 * Create encryption_keys table
 * Stores user encryption keys with versioning support
 */
const createEncryptionKeysTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS encryption_keys (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      public_key TEXT NOT NULL,
      private_key_vault_id UUID NOT NULL,
      key_version INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP WITH TIME ZONE,
      status TEXT CHECK (status IN ('active', 'rotating', 'revoked', 'archived')) DEFAULT 'active',
      algorithm TEXT DEFAULT 'RSA-4096',
      key_fingerprint TEXT NOT NULL,
      previous_key_id UUID REFERENCES encryption_keys(id),
      rotated_at TIMESTAMP WITH TIME ZONE,
      rotation_reason TEXT,
      metadata JSONB DEFAULT '{}',
      
      CONSTRAINT unique_active_key_per_user UNIQUE (user_id, status) WHERE status = 'active'
    );
    
    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_encryption_keys_user_version 
      ON encryption_keys(user_id, key_version DESC);
    
    CREATE INDEX IF NOT EXISTS idx_encryption_keys_status 
      ON encryption_keys(status) WHERE status IN ('active', 'rotating');
    
    CREATE INDEX IF NOT EXISTS idx_encryption_keys_expires 
      ON encryption_keys(expires_at) WHERE expires_at IS NOT NULL;
    
    CREATE INDEX IF NOT EXISTS idx_encryption_keys_fingerprint 
      ON encryption_keys(key_fingerprint);
    
    -- Function to ensure only one active key per user
    CREATE OR REPLACE FUNCTION ensure_single_active_key()
    RETURNS TRIGGER AS $$
    BEGIN
      IF NEW.status = 'active' THEN
        UPDATE encryption_keys 
        SET status = 'archived', 
            rotated_at = CURRENT_TIMESTAMP
        WHERE user_id = NEW.user_id 
          AND id != NEW.id 
          AND status = 'active';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    
    DROP TRIGGER IF EXISTS trigger_ensure_single_active_key ON encryption_keys;
    CREATE TRIGGER trigger_ensure_single_active_key
      AFTER INSERT OR UPDATE ON encryption_keys
      FOR EACH ROW
      EXECUTE FUNCTION ensure_single_active_key();
  `;
  
  return db.query(query);
};

/**
 * Create encrypted_messages table
 * Stores encrypted message content with encryption metadata
 */
const createEncryptedMessagesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS encrypted_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id UUID NOT NULL UNIQUE,
      encrypted_content TEXT NOT NULL,
      encrypted_key TEXT NOT NULL,
      key_version INTEGER NOT NULL,
      sender_key_id UUID NOT NULL REFERENCES encryption_keys(id),
      nonce TEXT NOT NULL,
      authentication_tag TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'aes-256-gcm',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP WITH TIME ZONE,
      content_hash TEXT NOT NULL,
      metadata JSONB DEFAULT '{}',
      
      CONSTRAINT fk_sender_key FOREIGN KEY (sender_key_id) 
        REFERENCES encryption_keys(id) ON DELETE RESTRICT
    );
    
    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_encrypted_messages_message_id 
      ON encrypted_messages(message_id);
    
    CREATE INDEX IF NOT EXISTS idx_encrypted_messages_created 
      ON encrypted_messages(created_at DESC);
    
    CREATE INDEX IF NOT EXISTS idx_encrypted_messages_sender_key 
      ON encrypted_messages(sender_key_id);
    
    CREATE INDEX IF NOT EXISTS idx_encrypted_messages_expires 
      ON encrypted_messages(expires_at) WHERE expires_at IS NOT NULL;
    
    -- Partial index for active messages
    CREATE INDEX IF NOT EXISTS idx_encrypted_messages_active 
      ON encrypted_messages(message_id, created_at) 
      WHERE expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP;
  `;
  
  return db.query(query);
};

/**
 * Create message_signatures table
 * Stores message signatures for authenticity verification
 */
const createMessageSignaturesTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS message_signatures (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      message_id UUID NOT NULL,
      sender_id UUID NOT NULL,
      signature TEXT NOT NULL,
      signature_algorithm TEXT NOT NULL DEFAULT 'SHA256',
      key_id UUID NOT NULL REFERENCES encryption_keys(id),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      verified_at TIMESTAMP WITH TIME ZONE,
      verification_status TEXT CHECK (verification_status IN ('pending', 'verified', 'failed', 'expired')),
      verification_attempts INTEGER DEFAULT 0,
      last_verification_attempt TIMESTAMP WITH TIME ZONE,
      metadata JSONB DEFAULT '{}',
      
      CONSTRAINT unique_message_signature UNIQUE (message_id, sender_id)
    );
    
    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_message_signatures_message 
      ON message_signatures(message_id);
    
    CREATE INDEX IF NOT EXISTS idx_message_signatures_sender 
      ON message_signatures(sender_id, verified_at DESC);
    
    CREATE INDEX IF NOT EXISTS idx_message_signatures_verification 
      ON message_signatures(verification_status) 
      WHERE verification_status IN ('pending', 'failed');
    
    CREATE INDEX IF NOT EXISTS idx_message_signatures_key 
      ON message_signatures(key_id);
    
    -- Composite index for signature lookups
    CREATE INDEX IF NOT EXISTS idx_message_signatures_lookup 
      ON message_signatures(message_id, sender_id, verification_status);
  `;
  
  return db.query(query);
};

/**
 * Create audit log table for encryption operations
 */
const createEncryptionAuditTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS encryption_audit_log (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      operation_type TEXT NOT NULL CHECK (operation_type IN (
        'key_generation', 'key_rotation', 'key_revocation',
        'message_encryption', 'message_decryption',
        'signature_creation', 'signature_verification',
        'key_access', 'suspicious_activity'
      )),
      user_id UUID NOT NULL,
      key_id UUID,
      message_id UUID,
      ip_address INET,
      user_agent TEXT,
      success BOOLEAN NOT NULL,
      error_message TEXT,
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    
    -- Indexes for audit queries
    CREATE INDEX IF NOT EXISTS idx_audit_user_operation 
      ON encryption_audit_log(user_id, operation_type, created_at DESC);
    
    CREATE INDEX IF NOT EXISTS idx_audit_suspicious 
      ON encryption_audit_log(created_at DESC) 
      WHERE operation_type = 'suspicious_activity';
    
    CREATE INDEX IF NOT EXISTS idx_audit_failures 
      ON encryption_audit_log(created_at DESC) 
      WHERE success = false;
  `;
  
  return db.query(query);
};

/**
 * Create session keys table for conversation encryption
 */
const createSessionKeysTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS session_keys (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID NOT NULL,
      session_key_encrypted JSONB NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'aes-256-gcm',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
      created_by UUID NOT NULL,
      participant_count INTEGER NOT NULL,
      status TEXT CHECK (status IN ('active', 'expired', 'revoked')) DEFAULT 'active',
      
      CONSTRAINT unique_active_session_key UNIQUE (conversation_id, status) WHERE status = 'active'
    );
    
    CREATE INDEX IF NOT EXISTS idx_session_keys_conversation 
      ON session_keys(conversation_id, status);
    
    CREATE INDEX IF NOT EXISTS idx_session_keys_expires 
      ON session_keys(expires_at) WHERE status = 'active';
  `;
  
  return db.query(query);
};

/**
 * Initialize all encryption-related tables
 */
const initializeEncryptionSchema = async () => {
  try {
    console.log('Creating encryption schema...');
    
    await createEncryptionKeysTable();
    console.log('✓ encryption_keys table created');
    
    await createEncryptedMessagesTable();
    console.log('✓ encrypted_messages table created');
    
    await createMessageSignaturesTable();
    console.log('✓ message_signatures table created');
    
    await createEncryptionAuditTable();
    console.log('✓ encryption_audit_log table created');
    
    await createSessionKeysTable();
    console.log('✓ session_keys table created');
    
    console.log('Encryption schema initialized successfully');
  } catch (error) {
    console.error('Failed to initialize encryption schema:', error);
    throw error;
  }
};

/**
 * Drop all encryption-related tables (use with caution!)
 */
const dropEncryptionSchema = async () => {
  const query = `
    DROP TABLE IF EXISTS session_keys CASCADE;
    DROP TABLE IF EXISTS encryption_audit_log CASCADE;
    DROP TABLE IF EXISTS message_signatures CASCADE;
    DROP TABLE IF EXISTS encrypted_messages CASCADE;
    DROP TABLE IF EXISTS encryption_keys CASCADE;
    DROP FUNCTION IF EXISTS ensure_single_active_key() CASCADE;
  `;
  
  return db.query(query);
};

module.exports = {
  initializeEncryptionSchema,
  dropEncryptionSchema,
  createEncryptionKeysTable,
  createEncryptedMessagesTable,
  createMessageSignaturesTable,
  createEncryptionAuditTable,
  createSessionKeysTable
};