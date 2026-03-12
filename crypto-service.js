/**
 * crypto-service.js
 * Core cryptographic operations for end-to-end encryption
 * 
 * Features:
 * - RSA-4096 for asymmetric encryption (key exchange)
 * - AES-256-GCM for symmetric encryption (message content)
 * - Message signing and verification
 * - Key generation and rotation
 */

const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');

class CryptoService {
  constructor() {
    this.algorithm = 'aes-256-gcm';
    this.rsaKeySize = 4096;
    this.keyCache = new Map(); // 5-minute cache for decrypted keys
    this.cacheTimeout = 5 * 60 * 1000; // 5 minutes in milliseconds
  }

  /**
   * Generate RSA keypair for a user
   * @returns {Object} { publicKey, privateKey, keyId }
   */
  async generateKeypair() {
    try {
      const keyId = crypto.randomUUID();
      
      return new Promise((resolve, reject) => {
        crypto.generateKeyPair('rsa', {
          modulusLength: this.rsaKeySize,
          publicKeyEncoding: {
            type: 'spki',
            format: 'pem'
          },
          privateKeyEncoding: {
            type: 'pkcs8',
            format: 'pem'
          }
        }, (err, publicKey, privateKey) => {
          if (err) {
            console.error('Error generating keypair:', err);
            return reject(err);
          }
          
          resolve({
            keyId,
            publicKey,
            privateKey,
            createdAt: new Date().toISOString(),
            keyVersion: 1,
            algorithm: 'RSA-4096'
          });
        });
      });
    } catch (error) {
      console.error('Failed to generate keypair:', error);
      throw new Error('Keypair generation failed');
    }
  }

  /**
   * Encrypt message content using AES-256-GCM
   * @param {String} content - Message content to encrypt
   * @param {String} recipientPublicKey - Recipient's public key
   * @returns {Object} Encrypted data with metadata
   */
  async encryptMessage(content, recipientPublicKey) {
    try {
      // Generate a random AES key for this message
      const aesKey = crypto.randomBytes(32); // 256 bits
      const iv = crypto.randomBytes(16); // 128 bits
      
      // Create cipher
      const cipher = crypto.createCipheriv(this.algorithm, aesKey, iv);
      
      // Encrypt the content
      const encrypted = Buffer.concat([
        cipher.update(content, 'utf8'),
        cipher.final()
      ]);
      
      // Get the authentication tag
      const authTag = cipher.getAuthTag();
      
      // Encrypt the AES key with recipient's RSA public key
      const encryptedAesKey = crypto.publicEncrypt(
        {
          key: recipientPublicKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256'
        },
        aesKey
      );
      
      return {
        encryptedContent: encrypted.toString('base64'),
        encryptedKey: encryptedAesKey.toString('base64'),
        nonce: iv.toString('base64'),
        authenticationTag: authTag.toString('base64'),
        algorithm: this.algorithm,
        keyVersion: 1,
        encryptedAt: new Date().toISOString()
      };
    } catch (error) {
      console.error('Encryption failed:', error);
      throw new Error('Message encryption failed');
    }
  }

  /**
   * Decrypt message content
   * @param {Object} encryptedData - Encrypted message data
   * @param {String} privateKey - Recipient's private key
   * @returns {String} Decrypted content
   */
  async decryptMessage(encryptedData, privateKey) {
    try {
      // Decrypt the AES key using RSA private key
      const aesKey = crypto.privateDecrypt(
        {
          key: privateKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256'
        },
        Buffer.from(encryptedData.encryptedKey, 'base64')
      );
      
      // Prepare decryption
      const iv = Buffer.from(encryptedData.nonce, 'base64');
      const authTag = Buffer.from(encryptedData.authenticationTag, 'base64');
      const encrypted = Buffer.from(encryptedData.encryptedContent, 'base64');
      
      // Create decipher
      const decipher = crypto.createDecipheriv(this.algorithm, aesKey, iv);
      decipher.setAuthTag(authTag);
      
      // Decrypt the content
      const decrypted = Buffer.concat([
        decipher.update(encrypted),
        decipher.final()
      ]);
      
      return decrypted.toString('utf8');
    } catch (error) {
      console.error('Decryption failed:', error);
      throw new Error('Message decryption failed');
    }
  }

  /**
   * Sign a message with private key
   * @param {String} message - Message to sign
   * @param {String} privateKey - Sender's private key
   * @returns {String} Base64 encoded signature
   */
  async signMessage(message, privateKey) {
    try {
      const sign = crypto.createSign('SHA256');
      sign.update(message);
      sign.end();
      
      const signature = sign.sign(privateKey);
      return signature.toString('base64');
    } catch (error) {
      console.error('Message signing failed:', error);
      throw new Error('Failed to sign message');
    }
  }

  /**
   * Verify message signature
   * @param {String} message - Original message
   * @param {String} signature - Base64 encoded signature
   * @param {String} publicKey - Sender's public key
   * @returns {Boolean} True if signature is valid
   */
  async verifySignature(message, signature, publicKey) {
    try {
      const verify = crypto.createVerify('SHA256');
      verify.update(message);
      verify.end();
      
      return verify.verify(publicKey, Buffer.from(signature, 'base64'));
    } catch (error) {
      console.error('Signature verification failed:', error);
      return false;
    }
  }

  /**
   * Generate session key for conversation
   * @returns {Object} Session key data
   */
  async generateSessionKey() {
    try {
      const sessionKey = crypto.randomBytes(32); // 256 bits
      const keyId = crypto.randomUUID();
      
      return {
        keyId,
        sessionKey: sessionKey.toString('base64'),
        algorithm: 'aes-256-gcm',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() // 24 hours
      };
    } catch (error) {
      console.error('Session key generation failed:', error);
      throw new Error('Failed to generate session key');
    }
  }

  /**
   * Rotate encryption keys
   * @param {String} userId - User ID for key rotation
   * @param {Object} currentKey - Current key data
   * @returns {Object} New key data
   */
  async rotateKeys(userId, currentKey) {
    try {
      // Generate new keypair
      const newKeys = await this.generateKeypair();
      
      // Set new key version
      newKeys.keyVersion = (currentKey.keyVersion || 0) + 1;
      newKeys.previousKeyId = currentKey.keyId;
      newKeys.rotatedAt = new Date().toISOString();
      newKeys.userId = userId;
      
      // Clear key cache for this user
      this.clearCacheForUser(userId);
      
      return newKeys;
    } catch (error) {
      console.error('Key rotation failed:', error);
      throw new Error('Failed to rotate keys');
    }
  }

  /**
   * Cache decrypted private key
   * @param {String} userId - User ID
   * @param {String} privateKey - Decrypted private key
   */
  cachePrivateKey(userId, privateKey) {
    const cacheEntry = {
      key: privateKey,
      timestamp: Date.now()
    };
    
    this.keyCache.set(userId, cacheEntry);
    
    // Auto-clear after timeout
    setTimeout(() => {
      this.keyCache.delete(userId);
    }, this.cacheTimeout);
  }

  /**
   * Get cached private key
   * @param {String} userId - User ID
   * @returns {String|null} Cached private key or null
   */
  getCachedPrivateKey(userId) {
    const cached = this.keyCache.get(userId);
    
    if (!cached) return null;
    
    // Check if cache is still valid
    if (Date.now() - cached.timestamp > this.cacheTimeout) {
      this.keyCache.delete(userId);
      return null;
    }
    
    return cached.key;
  }

  /**
   * Clear cache for user
   * @param {String} userId - User ID
   */
  clearCacheForUser(userId) {
    this.keyCache.delete(userId);
  }

  /**
   * Clear all cached keys
   */
  clearAllCache() {
    this.keyCache.clear();
  }

  /**
   * Validate key expiration
   * @param {Object} keyData - Key data with expiresAt
   * @returns {Boolean} True if key is still valid
   */
  isKeyValid(keyData) {
    if (!keyData.expiresAt) return true;
    
    const expiryDate = new Date(keyData.expiresAt);
    return expiryDate > new Date();
  }

  /**
   * Generate key fingerprint
   * @param {String} publicKey - Public key in PEM format
   * @returns {String} Key fingerprint
   */
  generateKeyFingerprint(publicKey) {
    const hash = crypto.createHash('sha256');
    hash.update(publicKey);
    return hash.digest('hex');
  }
}

// Export singleton instance
module.exports = new CryptoService();