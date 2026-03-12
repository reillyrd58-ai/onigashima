/**
 * routes/crypto.js
 * API endpoints for cryptographic operations
 * 
 * Endpoints:
 * - GET /crypto/public-key - Get user's public key
 * - POST /crypto/key-exchange - Exchange keys for conversation
 * - POST /crypto/encrypt - Encrypt message
 * - GET /crypto/keys - List available keys
 * - POST /crypto/rotate-key - Rotate encryption keys
 */

const express = require('express');
const router = express.Router();
const cryptoService = require('../crypto-service');
const keyVaultService = require('../key-vault-service');

/**
 * GET /crypto/public-key
 * Get user's public key
 */
router.get('/public-key', async (req, res) => {
  try {
    const { userId } = req.query;
    
    if (!userId) {
      return res.status(400).json({
        error: 'User ID is required',
        code: 'MISSING_USER_ID'
      });
    }
    
    // Get user's active public key from database
    const keyData = await keyVaultService.getActivePublicKey(userId);
    
    if (!keyData) {
      return res.status(404).json({
        error: 'No public key found for user',
        code: 'KEY_NOT_FOUND'
      });
    }
    
    res.json({
      userId,
      publicKey: keyData.publicKey,
      keyVersion: keyData.keyVersion,
      keyId: keyData.keyId,
      expiresAt: keyData.expiresAt,
      fingerprint: cryptoService.generateKeyFingerprint(keyData.publicKey),
      algorithm: keyData.algorithm || 'RSA-4096'
    });
  } catch (error) {
    console.error('Error fetching public key:', error);
    res.status(500).json({
      error: 'Failed to retrieve public key',
      code: 'INTERNAL_ERROR'
    });
  }
});

/**
 * POST /crypto/key-exchange
 * Exchange keys for new conversation
 */
router.post('/key-exchange', async (req, res) => {
  try {
    const { conversationId, participantIds } = req.body;
    
    if (!conversationId || !participantIds || !Array.isArray(participantIds)) {
      return res.status(400).json({
        error: 'conversationId and participantIds array are required',
        code: 'MISSING_PARAMETERS'
      });
    }
    
    // Generate session key for the conversation
    const sessionKeyData = await cryptoService.generateSessionKey();
    
    // Get public keys for all participants
    const participantKeys = await Promise.all(
      participantIds.map(id => keyVaultService.getActivePublicKey(id))
    );
    
    // Encrypt session key for each participant
    const encryptedKeys = await Promise.all(
      participantKeys.map(async (keyData, index) => {
        if (!keyData) {
          return {
            userId: participantIds[index],
            error: 'No public key found'
          };
        }
        
        const encrypted = await cryptoService.encryptMessage(
          sessionKeyData.sessionKey,
          keyData.publicKey
        );
        
        return {
          userId: participantIds[index],
          encryptedSessionKey: encrypted.encryptedKey,
          keyVersion: keyData.keyVersion
        };
      })
    );
    
    res.json({
      conversationId,
      sessionKeyId: sessionKeyData.keyId,
      expiresAt: sessionKeyData.expiresAt,
      algorithm: sessionKeyData.algorithm,
      participantKeys: encryptedKeys
    });
  } catch (error) {
    console.error('Key exchange failed:', error);
    res.status(500).json({
      error: 'Failed to perform key exchange',
      code: 'KEY_EXCHANGE_FAILED'
    });
  }
});

/**
 * POST /crypto/encrypt
 * Encrypt message
 */
router.post('/encrypt', async (req, res) => {
  try {
    const { messageId, content, recipientPublicKey } = req.body;
    
    if (!messageId || !content || !recipientPublicKey) {
      return res.status(400).json({
        error: 'messageId, content, and recipientPublicKey are required',
        code: 'MISSING_PARAMETERS'
      });
    }
    
    // Encrypt the message
    const encryptedData = await cryptoService.encryptMessage(content, recipientPublicKey);
    
    res.json({
      messageId,
      encryptedContent: encryptedData.encryptedContent,
      encryptedKey: encryptedData.encryptedKey,
      nonce: encryptedData.nonce,
      tag: encryptedData.authenticationTag,
      keyVersion: encryptedData.keyVersion,
      algorithm: encryptedData.algorithm,
      encryptedAt: encryptedData.encryptedAt
    });
  } catch (error) {
    console.error('Encryption failed:', error);
    res.status(500).json({
      error: 'Failed to encrypt message',
      code: 'ENCRYPTION_FAILED'
    });
  }
});

/**
 * GET /crypto/keys
 * List available keys
 */
router.get('/keys', async (req, res) => {
  try {
    const { userId, includeExpired } = req.query;
    
    // Get keys based on parameters
    let keys;
    if (userId) {
      keys = await keyVaultService.getUserKeys(userId, includeExpired === 'true');
    } else {
      keys = await keyVaultService.getAllPublicKeys(includeExpired === 'true');
    }
    
    // Format response
    const formattedKeys = keys.map(key => ({
      userId: key.userId,
      keyId: key.keyId,
      publicKey: key.publicKey,
      keyVersion: key.keyVersion,
      status: key.status,
      createdAt: key.createdAt,
      expiresAt: key.expiresAt,
      fingerprint: cryptoService.generateKeyFingerprint(key.publicKey)
    }));
    
    res.json({
      count: formattedKeys.length,
      keys: formattedKeys
    });
  } catch (error) {
    console.error('Error listing keys:', error);
    res.status(500).json({
      error: 'Failed to list keys',
      code: 'INTERNAL_ERROR'
    });
  }
});

/**
 * POST /crypto/rotate-key
 * Rotate encryption keys
 */
router.post('/rotate-key', async (req, res) => {
  try {
    const { userId } = req.body;
    
    if (!userId) {
      return res.status(400).json({
        error: 'userId is required',
        code: 'MISSING_USER_ID'
      });
    }
    
    // Get current key
    const currentKey = await keyVaultService.getActivePublicKey(userId);
    
    if (!currentKey) {
      return res.status(404).json({
        error: 'No active key found for user',
        code: 'KEY_NOT_FOUND'
      });
    }
    
    // Rotate keys
    const newKeyData = await cryptoService.rotateKeys(userId, currentKey);
    
    // Store new keys
    await keyVaultService.storeKeyPair(userId, newKeyData);
    
    // Mark old key as rotating
    await keyVaultService.markKeyRotating(currentKey.keyId);
    
    // Calculate rotation deadline (7 days)
    const rotationDeadline = new Date();
    rotationDeadline.setDate(rotationDeadline.getDate() + 7);
    
    res.json({
      newKeyId: newKeyData.keyId,
      keyVersion: newKeyData.keyVersion,
      publicKey: newKeyData.publicKey,
      rotationDeadline: rotationDeadline.toISOString(),
      previousKeyId: currentKey.keyId,
      message: 'Key rotation initiated successfully'
    });
  } catch (error) {
    console.error('Key rotation failed:', error);
    res.status(500).json({
      error: 'Failed to rotate keys',
      code: 'ROTATION_FAILED'
    });
  }
});

module.exports = router;