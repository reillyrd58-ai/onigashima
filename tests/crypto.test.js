const request = require('supertest');
const crypto = require('crypto');
const fs = require('fs').promises;
const CryptoService = require('../services/crypto-service');
const app = require('../app');

// Mock dependencies
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    req.user = { id: 1, email: 'test@example.com' };
    next();
  }
}));

jest.mock('fs').promises;

describe('Crypto Service Tests', () => {
  let cryptoService;
  let mockVault;

  beforeEach(() => {
    mockVault = {
      getKey: jest.fn(),
      storeKey: jest.fn(),
      rotateKey: jest.fn()
    };
    cryptoService = new CryptoService(mockVault);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Key Generation', () => {
    test('should generate RSA-4096 key pair', async () => {
      const { publicKey, privateKey } = await cryptoService.generateKeyPair();
      
      expect(publicKey).toContain('BEGIN PUBLIC KEY');
      expect(privateKey).toContain('BEGIN PRIVATE KEY');
      
      // Verify key strength
      const keyObject = crypto.createPublicKey(publicKey);
      expect(keyObject.asymmetricKeySize).toBe(512); // 4096 bits / 8
    });

    test('should generate AES-256 key', async () => {
      const key = await cryptoService.generateAESKey();
      
      expect(key).toBeInstanceOf(Buffer);
      expect(key.length).toBe(32); // 256 bits / 8
    });

    test('should generate unique keys', async () => {
      const key1 = await cryptoService.generateAESKey();
      const key2 = await cryptoService.generateAESKey();
      
      expect(key1).not.toEqual(key2);
    });
  });

  describe('Encryption', () => {
    let aesKey;
    
    beforeEach(async () => {
      aesKey = await cryptoService.generateAESKey();
    });

    test('should encrypt with AES-256-GCM', async () => {
      const plaintext = 'Secret message';
      const encrypted = await cryptoService.encryptAES(plaintext, aesKey);
      
      expect(encrypted).toHaveProperty('ciphertext');
      expect(encrypted).toHaveProperty('iv');
      expect(encrypted).toHaveProperty('authTag');
      expect(encrypted.ciphertext).not.toEqual(plaintext);
    });

    test('should encrypt different content differently', async () => {
      const encrypted1 = await cryptoService.encryptAES('Message 1', aesKey);
      const encrypted2 = await cryptoService.encryptAES('Message 2', aesKey);
      
      expect(encrypted1.ciphertext).not.toEqual(encrypted2.ciphertext);
      expect(encrypted1.iv).not.toEqual(encrypted2.iv);
    });

    test('should handle empty content', async () => {
      const encrypted = await cryptoService.encryptAES('', aesKey);
      
      expect(encrypted.ciphertext).toBeDefined();
      expect(encrypted.ciphertext.length).toBeGreaterThan(0);
    });

    test('should handle large content', async () => {
      const largeContent = 'x'.repeat(10000);
      const encrypted = await cryptoService.encryptAES(largeContent, aesKey);
      
      expect(encrypted.ciphertext).toBeDefined();
      expect(encrypted.ciphertext.length).toBeGreaterThan(10000);
    });

    test('should reject invalid key', async () => {
      const invalidKey = Buffer.from('short');
      
      await expect(cryptoService.encryptAES('test', invalidKey))
        .rejects.toThrow('Invalid key size');
    });
  });

  describe('Decryption', () => {
    let aesKey;
    
    beforeEach(async () => {
      aesKey = await cryptoService.generateAESKey();
    });

    test('should decrypt valid encrypted content', async () => {
      const plaintext = 'Secret message';
      const encrypted = await cryptoService.encryptAES(plaintext, aesKey);
      const decrypted = await cryptoService.decryptAES(encrypted, aesKey);
      
      expect(decrypted).toEqual(plaintext);
    });

    test('should fail with wrong key', async () => {
      const encrypted = await cryptoService.encryptAES('test', aesKey);
      const wrongKey = await cryptoService.generateAESKey();
      
      await expect(cryptoService.decryptAES(encrypted, wrongKey))
        .rejects.toThrow('Decryption failed');
    });

    test('should fail with corrupted data', async () => {
      const encrypted = await cryptoService.encryptAES('test', aesKey);
      encrypted.ciphertext = Buffer.from('corrupted');
      
      await expect(cryptoService.decryptAES(encrypted, aesKey))
        .rejects.toThrow('Decryption failed');
    });

    test('should fail with tampered auth tag', async () => {
      const encrypted = await cryptoService.encryptAES('test', aesKey);
      encrypted.authTag = Buffer.from('tampered');
      
      await expect(cryptoService.decryptAES(encrypted, aesKey))
        .rejects.toThrow('Authentication failed');
    });
  });

  describe('Signing', () => {
    let keyPair;
    
    beforeEach(async () => {
      keyPair = await cryptoService.generateKeyPair();
    });

    test('should create valid signatures', async () => {
      const data = 'Message to sign';
      const signature = await cryptoService.sign(data, keyPair.privateKey);
      
      expect(signature).toBeInstanceOf(Buffer);
      expect(signature.length).toBeGreaterThan(0);
    });

    test('should verify valid signatures', async () => {
      const data = 'Message to sign';
      const signature = await cryptoService.sign(data, keyPair.privateKey);
      const isValid = await cryptoService.verify(data, signature, keyPair.publicKey);
      
      expect(isValid).toBe(true);
    });

    test('should detect tampered data', async () => {
      const data = 'Original message';
      const signature = await cryptoService.sign(data, keyPair.privateKey);
      const isValid = await cryptoService.verify('Tampered message', signature, keyPair.publicKey);
      
      expect(isValid).toBe(false);
    });

    test('should detect tampered signature', async () => {
      const data = 'Message';
      const signature = await cryptoService.sign(data, keyPair.privateKey);
      signature[0] = signature[0] ^ 0xFF; // Flip bits
      
      const isValid = await cryptoService.verify(data, signature, keyPair.publicKey);
      expect(isValid).toBe(false);
    });
  });

  describe('Key Rotation', () => {
    test('should rotate keys with version tracking', async () => {
      const oldKey = await cryptoService.generateAESKey();
      mockVault.getKey.mockResolvedValue({ key: oldKey, version: 1 });
      
      const result = await cryptoService.rotateKey('user-1');
      
      expect(result).toHaveProperty('oldVersion', 1);
      expect(result).toHaveProperty('newVersion', 2);
      expect(result).toHaveProperty('newKey');
      expect(result.newKey).not.toEqual(oldKey);
    });

    test('should maintain backward compatibility', async () => {
      // Encrypt with old key
      const oldKey = await cryptoService.generateAESKey();
      const encrypted = await cryptoService.encryptAES('test', oldKey);
      
      // Store old key
      mockVault.getKey.mockResolvedValueOnce({ key: oldKey, version: 1 });
      
      // Rotate to new key
      await cryptoService.rotateKey('user-1');
      
      // Should still decrypt old data
      mockVault.getKey.mockResolvedValueOnce({ key: oldKey, version: 1 });
      const decrypted = await cryptoService.decryptWithVersion(encrypted, 1, 'user-1');
      
      expect(decrypted).toEqual('test');
    });

    test('should handle rotation failures', async () => {
      mockVault.rotateKey.mockRejectedValue(new Error('Vault unavailable'));
      
      await expect(cryptoService.rotateKey('user-1'))
        .rejects.toThrow('Vault unavailable');
    });
  });
});

describe('Crypto Routes Tests', () => {
  const authToken = 'Bearer test-jwt-token';
  let mockCryptoService;

  beforeEach(() => {
    mockCryptoService = {
      getPublicKey: jest.fn(),
      exchangeKeys: jest.fn(),
      encrypt: jest.fn(),
      rotateKey: jest.fn()
    };
    app.locals.cryptoService = mockCryptoService;
  });

  describe('GET /crypto/public-key', () => {
    test('should return public key', async () => {
      const publicKey = '-----BEGIN PUBLIC KEY-----\nMIICIjANBgkq...';
      mockCryptoService.getPublicKey.mockResolvedValue(publicKey);

      const response = await request(app)
        .get('/api/crypto/public-key')
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('publicKey', publicKey);
      expect(response.body).toHaveProperty('algorithm', 'RSA-4096');
    });
  });

  describe('POST /crypto/key-exchange', () => {
    test('should exchange keys', async () => {
      const clientPublicKey = '-----BEGIN PUBLIC KEY-----...';
      mockCryptoService.exchangeKeys.mockResolvedValue({
        sessionId: 'session-123',
        encryptedSessionKey: Buffer.from('encrypted').toString('base64')
      });

      const response = await request(app)
        .post('/api/crypto/key-exchange')
        .set('Authorization', authToken)
        .send({ publicKey: clientPublicKey });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('sessionId');
      expect(response.body).toHaveProperty('encryptedSessionKey');
    });

    test('should validate public key', async () => {
      const response = await request(app)
        .post('/api/crypto/key-exchange')
        .set('Authorization', authToken)
        .send({ publicKey: 'invalid-key' });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Invalid public key');
    });
  });

  describe('POST /crypto/encrypt', () => {
    test('should encrypt message', async () => {
      mockCryptoService.encrypt.mockResolvedValue({
        messageId: 'msg-123',
        encrypted: {
          ciphertext: Buffer.from('encrypted').toString('base64'),
          iv: Buffer.from('iv').toString('base64'),
          authTag: Buffer.from('tag').toString('base64')
        },
        keyVersion: 1
      });

      const response = await request(app)
        .post('/api/crypto/encrypt')
        .set('Authorization', authToken)
        .send({
          conversationId: 123,
          content: 'Secret message'
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('messageId');
      expect(response.body).toHaveProperty('encrypted');
      expect(response.body).toHaveProperty('keyVersion');
    });

    test('should require content', async () => {
      const response = await request(app)
        .post('/api/crypto/encrypt')
        .set('Authorization', authToken)
        .send({ conversationId: 123 });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Content is required');
    });
  });

  describe('POST /crypto/rotate-key', () => {
    test('should rotate encryption key', async () => {
      mockCryptoService.rotateKey.mockResolvedValue({
        oldVersion: 1,
        newVersion: 2,
        rotatedAt: new Date().toISOString()
      });

      const response = await request(app)
        .post('/api/crypto/rotate-key')
        .set('Authorization', authToken);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('oldVersion');
      expect(response.body).toHaveProperty('newVersion');
      expect(response.body).toHaveProperty('rotatedAt');
    });

    test('should handle rotation errors', async () => {
      mockCryptoService.rotateKey.mockRejectedValue(new Error('Rotation failed'));

      const response = await request(app)
        .post('/api/crypto/rotate-key')
        .set('Authorization', authToken);

      expect(response.status).toBe(500);
      expect(response.body.error).toContain('Key rotation failed');
    });
  });

  describe('Error Cases', () => {
    test('should handle expired keys', async () => {
      mockCryptoService.encrypt.mockRejectedValue(new Error('Key expired'));

      const response = await request(app)
        .post('/api/crypto/encrypt')
        .set('Authorization', authToken)
        .send({
          conversationId: 123,
          content: 'test'
        });

      expect(response.status).toBe(410);
      expect(response.body.error).toContain('Key expired');
    });

    test('should handle invalid signatures', async () => {
      const response = await request(app)
        .post('/api/crypto/verify')
        .set('Authorization', authToken)
        .send({
          data: 'test',
          signature: 'invalid'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Invalid signature');
    });

    test('should handle vault failures', async () => {
      mockCryptoService.getPublicKey.mockRejectedValue(new Error('Vault unavailable'));

      const response = await request(app)
        .get('/api/crypto/public-key')
        .set('Authorization', authToken);

      expect(response.status).toBe(503);
      expect(response.body.error).toContain('Service unavailable');
    });
  });

  describe('Performance Benchmarks', () => {
    test('should encrypt within 50ms', async () => {
      const start = Date.now();
      
      mockCryptoService.encrypt.mockResolvedValue({
        messageId: 'test',
        encrypted: {},
        keyVersion: 1
      });

      await request(app)
        .post('/api/crypto/encrypt')
        .set('Authorization', authToken)
        .send({
          conversationId: 123,
          content: 'x'.repeat(1000)
        });

      const duration = Date.now() - start;
      expect(duration).toBeLessThan(50);
    });

    test('should decrypt within 50ms', async () => {
      // Benchmark decryption performance
      const cryptoService = new CryptoService();
      const key = await cryptoService.generateAESKey();
      const encrypted = await cryptoService.encryptAES('x'.repeat(1000), key);
      
      const start = Date.now();
      await cryptoService.decryptAES(encrypted, key);
      const duration = Date.now() - start;
      
      expect(duration).toBeLessThan(50);
    });
  });
});