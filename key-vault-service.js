/**
 * key-vault-service.js
 * Secure storage service for private keys
 * 
 * Features:
 * - Encrypted storage for private keys
 * - Support for external vaults (AWS Secrets Manager, HashiCorp Vault)
 * - Key caching with automatic expiration
 * - Audit logging for all key access
 */

const crypto = require('crypto');
const db = require('./db');

class KeyVaultService {
  constructor() {
    this.masterKeyId = process.env.MASTER_KEY_ID || 'default-master-key';
    this.vaultType = process.env.VAULT_TYPE || 'local'; // 'local', 'aws', 'hashicorp'
    this.keyCache = new Map();
    this.cacheTimeout = 5 * 60 * 1000; // 5 minutes
    this.auditLogger = this.initAuditLogger();
  }

  /**
   * Initialize audit logger
   */
  initAuditLogger() {
    return {
      log: async (operation, userId, keyId, success, metadata = {}) => {
        try {
          await db.query(
            `INSERT INTO encryption_audit_log 
            (operation_type, user_id, key_id, success, metadata, ip_address) 
            VALUES ($1, $2, $3, $4, $5, $6)`,
            [operation, userId, keyId, success, metadata, metadata.ipAddress || null]
          );
        } catch (error) {
          console.error('Audit logging failed:', error);
        }
      }
    };
  }

  /**
   * Store a key pair securely
   * @param {String} userId - User ID
   * @param {Object} keyData - Key pair data
   */
  async storeKeyPair(userId, keyData) {
    const transaction = await db.beginTransaction();
    
    try {
      // Encrypt the private key before storage
      const encryptedPrivateKey = await this.encryptPrivateKey(keyData.privateKey);
      const vaultId = crypto.randomUUID();
      
      // Store encrypted private key in vault
      await this.storeInVault(vaultId, encryptedPrivateKey);
      
      // Store public key and metadata in database
      const result = await transaction.query(
        `INSERT INTO encryption_keys 
        (user_id, public_key, private_key_vault_id, key_version, 
         expires_at, key_fingerprint, algorithm, metadata)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *`,
        [
          userId,
          keyData.publicKey,
          vaultId,
          keyData.keyVersion || 1,
          keyData.expiresAt || null,
          crypto.createHash('sha256').update(keyData.publicKey).digest('hex'),
          keyData.algorithm || 'RSA-4096',
          { createdAt: new Date().toISOString() }
        ]
      );
      
      await transaction.commit();
      
      // Audit log
      await this.auditLogger.log('key_generation', userId, result.rows[0].id, true, {
        keyVersion: keyData.keyVersion,
        algorithm: keyData.algorithm
      });
      
      return result.rows[0];
    } catch (error) {
      await transaction.rollback();
      await this.auditLogger.log('key_generation', userId, null, false, {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Encrypt private key with master key
   * @param {String} privateKey - Private key to encrypt
   */
  async encryptPrivateKey(privateKey) {
    const masterKey = await this.getMasterKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
    
    const encrypted = Buffer.concat([
      cipher.update(privateKey, 'utf8'),
      cipher.final()
    ]);
    
    const authTag = cipher.getAuthTag();
    
    return {
      encrypted: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      algorithm: 'aes-256-gcm'
    };
  }

  /**
   * Decrypt private key
   * @param {Object} encryptedData - Encrypted key data
   */
  async decryptPrivateKey(encryptedData) {
    const masterKey = await this.getMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      masterKey,
      Buffer.from(encryptedData.iv, 'base64')
    );
    
    decipher.setAuthTag(Buffer.from(encryptedData.authTag, 'base64'));
    
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedData.encrypted, 'base64')),
      decipher.final()
    ]);
    
    return decrypted.toString('utf8');
  }

  /**
   * Get master key for encryption
   */
  async getMasterKey() {
    if (this.vaultType === 'aws') {
      // AWS Secrets Manager integration
      return this.getAWSMasterKey();
    } else if (this.vaultType === 'hashicorp') {
      // HashiCorp Vault integration
      return this.getHashiCorpMasterKey();
    } else {
      // Local development key (DO NOT USE IN PRODUCTION)
      const envKey = process.env.MASTER_ENCRYPTION_KEY;
      if (!envKey) {
        throw new Error('Master encryption key not configured');
      }
      return Buffer.from(envKey, 'hex');
    }
  }

  /**
   * Store encrypted data in vault
   * @param {String} vaultId - Vault entry ID
   * @param {Object} encryptedData - Encrypted data
   */
  async storeInVault(vaultId, encryptedData) {
    if (this.vaultType === 'aws') {
      // Store in AWS Secrets Manager
      return this.storeInAWS(vaultId, encryptedData);
    } else if (this.vaultType === 'hashicorp') {
      // Store in HashiCorp Vault
      return this.storeInHashiCorp(vaultId, encryptedData);
    } else {
      // Store in local database (encrypted)
      await db.query(
        `INSERT INTO key_vault (vault_id, encrypted_data, created_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (vault_id) DO UPDATE SET encrypted_data = $2`,
        [vaultId, JSON.stringify(encryptedData)]
      );
    }
  }

  /**
   * Retrieve encrypted data from vault
   * @param {String} vaultId - Vault entry ID
   */
  async retrieveFromVault(vaultId) {
    if (this.vaultType === 'aws') {
      return this.retrieveFromAWS(vaultId);
    } else if (this.vaultType === 'hashicorp') {
      return this.retrieveFromHashiCorp(vaultId);
    } else {
      const result = await db.query(
        'SELECT encrypted_data FROM key_vault WHERE vault_id = $1',
        [vaultId]
      );
      
      if (result.rows.length === 0) {
        throw new Error('Vault entry not found');
      }
      
      return JSON.parse(result.rows[0].encrypted_data);
    }
  }

  /**
   * Get private key for user
   * @param {String} userId - User ID
   * @param {String} keyId - Optional specific key ID
   */
  async getPrivateKey(userId, keyId = null) {
    try {
      // Check cache first
      const cacheKey = `${userId}:${keyId || 'active'}`;
      const cached = this.keyCache.get(cacheKey);
      
      if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
        await this.auditLogger.log('key_access', userId, keyId, true, {
          source: 'cache'
        });
        return cached.key;
      }
      
      // Get key metadata from database
      let query = `
        SELECT id, private_key_vault_id, status 
        FROM encryption_keys 
        WHERE user_id = $1
      `;
      const params = [userId];
      
      if (keyId) {
        query += ' AND id = $2';
        params.push(keyId);
      } else {
        query += ' AND status = $2';
        params.push('active');
      }
      
      const result = await db.query(query, params);
      
      if (result.rows.length === 0) {
        throw new Error('Key not found');
      }
      
      const keyData = result.rows[0];
      
      // Retrieve and decrypt private key
      const encryptedData = await this.retrieveFromVault(keyData.private_key_vault_id);
      const privateKey = await this.decryptPrivateKey(encryptedData);
      
      // Cache the key
      this.keyCache.set(cacheKey, {
        key: privateKey,
        timestamp: Date.now()
      });
      
      // Set auto-clear timeout
      setTimeout(() => {
        this.keyCache.delete(cacheKey);
      }, this.cacheTimeout);
      
      await this.auditLogger.log('key_access', userId, keyData.id, true, {
        source: 'vault'
      });
      
      return privateKey;
    } catch (error) {
      await this.auditLogger.log('key_access', userId, keyId, false, {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Get active public key for user
   * @param {String} userId - User ID
   */
  async getActivePublicKey(userId) {
    const result = await db.query(
      `SELECT * FROM encryption_keys 
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    
    return result.rows[0] || null;
  }

  /**
   * Get all public keys
   * @param {Boolean} includeExpired - Include expired keys
   */
  async getAllPublicKeys(includeExpired = false) {
    let query = 'SELECT * FROM encryption_keys WHERE status = $1';
    const params = ['active'];
    
    if (!includeExpired) {
      query += ' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)';
    }
    
    const result = await db.query(query, params);
    return result.rows;
  }

  /**
   * Get user's keys
   * @param {String} userId - User ID
   * @param {Boolean} includeArchived - Include archived keys
   */
  async getUserKeys(userId, includeArchived = false) {
    let query = 'SELECT * FROM encryption_keys WHERE user_id = $1';
    const params = [userId];
    
    if (!includeArchived) {
      query += " AND status != 'archived'";
    }
    
    query += ' ORDER BY key_version DESC';
    
    const result = await db.query(query, params);
    return result.rows;
  }

  /**
   * Mark key as rotating
   * @param {String} keyId - Key ID to mark
   */
  async markKeyRotating(keyId) {
    await db.query(
      "UPDATE encryption_keys SET status = 'rotating' WHERE id = $1",
      [keyId]
    );
  }

  /**
   * Clear key cache
   * @param {String} userId - Optional user ID to clear specific user
   */
  clearKeyCache(userId = null) {
    if (userId) {
      for (const [key] of this.keyCache) {
        if (key.startsWith(`${userId}:`)) {
          this.keyCache.delete(key);
        }
      }
    } else {
      this.keyCache.clear();
    }
  }
}

// Export singleton instance
module.exports = new KeyVaultService();