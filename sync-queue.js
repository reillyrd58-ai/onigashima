const EventEmitter = require('events');
const { v4: uuidv4 } = require('uuid');
const { broadcastToDevices } = require('./websocket-manager');
const { pool } = require('../db/connection');
const logger = require('../utils/logger');

class SyncQueue extends EventEmitter {
  constructor() {
    super();
    this.queue = new Map(); // userId -> Set of changes
    this.processingInterval = null;
    this.retryQueue = new Map(); // changeId -> {change, attempts, nextRetry}
    this.offlineQueue = new Map(); // deviceId -> Array of changes
    
    // Configuration
    this.BATCH_INTERVAL_MS = 1000; // Process every 1 second
    this.MAX_RETRY_ATTEMPTS = 5;
    this.RETRY_BASE_DELAY_MS = 1000;
    this.QUEUE_CLEANUP_INTERVAL_MS = 3600000; // 1 hour
    this.MAX_QUEUE_AGE_MS = 86400000; // 24 hours
    this.MAX_BATCH_SIZE = 100;
    
    this.start();
  }

  /**
   * Start the queue processor
   */
  start() {
    if (this.processingInterval) return;
    
    // Start batch processor
    this.processingInterval = setInterval(() => {
      this.processBatch();
    }, this.BATCH_INTERVAL_MS);

    // Start cleanup interval
    this.cleanupInterval = setInterval(() => {
      this.cleanupOldEntries();
    }, this.QUEUE_CLEANUP_INTERVAL_MS);

    logger.info('Sync queue started');
  }

  /**
   * Stop the queue processor
   */
  stop() {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }

    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    logger.info('Sync queue stopped');
  }

  /**
   * Queue a sync change
   * @param {string} userId - User ID
   * @param {Object} change - Change object
   */
  queueChange(userId, change) {
    try {
      if (!userId || !change) {
        throw new Error('Invalid parameters');
      }

      // Add unique ID and timestamp if not present
      change.id = change.id || uuidv4();
      change.timestamp = change.timestamp || new Date();
      change.userId = userId;

      // Get or create user queue
      if (!this.queue.has(userId)) {
        this.queue.set(userId, new Set());
      }

      const userQueue = this.queue.get(userId);
      
      // Check for duplicate changes
      const isDuplicate = Array.from(userQueue).some(existing => 
        this.isDuplicateChange(existing, change)
      );

      if (!isDuplicate) {
        userQueue.add(change);
        this.emit('change_queued', { userId, change });
      }

    } catch (error) {
      logger.error('Failed to queue change:', error);
      this.emit('queue_error', error);
    }
  }

  /**
   * Process a batch of queued changes
   */
  async processBatch() {
    if (this.queue.size === 0 && this.retryQueue.size === 0) return;

    try {
      // Process retry queue first
      await this.processRetryQueue();

      // Process main queue
      for (const [userId, changes] of this.queue.entries()) {
        if (changes.size === 0) continue;

        // Convert Set to Array and batch
        const changesArray = Array.from(changes);
        const batches = this.createBatches(changesArray, this.MAX_BATCH_SIZE);

        for (const batch of batches) {
          await this.processBatchForUser(userId, batch);
          
          // Remove processed changes from queue
          batch.forEach(change => changes.delete(change));
        }

        // Clean up empty user queues
        if (changes.size === 0) {
          this.queue.delete(userId);
        }
      }

    } catch (error) {
      logger.error('Batch processing error:', error);
      this.emit('batch_error', error);
    }
  }

  /**
   * Process a batch of changes for a specific user
   * @param {string} userId - User ID
   * @param {Array} batch - Array of changes
   */
  async processBatchForUser(userId, batch) {
    try {
      // Get online devices for user
      const devicesQuery = `
        SELECT device_id, online_status 
        FROM device_state 
        WHERE user_id = $1;
      `;

      const devicesResult = await pool.query(devicesQuery, [userId]);
      const devices = devicesResult.rows;

      const onlineDevices = devices.filter(d => d.online_status === 'online');
      const offlineDevices = devices.filter(d => d.online_status !== 'online');

      // Deduplicate and optimize batch
      const optimizedBatch = this.optimizeBatch(batch);

      // Broadcast to online devices via WebSocket
      if (onlineDevices.length > 0) {
        const payload = {
          type: 'sync_batch',
          changes: optimizedBatch,
          batchId: uuidv4(),
          timestamp: new Date()
        };

        await broadcastToDevices(userId, payload);
        
        this.emit('batch_sent', {
          userId,
          deviceCount: onlineDevices.length,
          changeCount: optimizedBatch.length
        });
      }

      // Queue for offline devices
      offlineDevices.forEach(device => {
        this.queueForOfflineDevice(device.device_id, optimizedBatch);
      });

    } catch (error) {
      logger.error('Failed to process batch for user:', error);
      
      // Add to retry queue
      batch.forEach(change => {
        this.addToRetryQueue(change);
      });
    }
  }

  /**
   * Queue changes for offline device
   * @param {string} deviceId - Device ID
   * @param {Array} changes - Changes to queue
   */
  queueForOfflineDevice(deviceId, changes) {
    if (!this.offlineQueue.has(deviceId)) {
      this.offlineQueue.set(deviceId, []);
    }

    const deviceQueue = this.offlineQueue.get(deviceId);
    deviceQueue.push(...changes);

    // Limit queue size
    if (deviceQueue.length > 1000) {
      deviceQueue.splice(0, deviceQueue.length - 1000);
    }
  }

  /**
   * Get and clear offline queue for device
   * @param {string} deviceId - Device ID
   * @returns {Array} Queued changes
   */
  getOfflineQueue(deviceId) {
    const changes = this.offlineQueue.get(deviceId) || [];
    this.offlineQueue.delete(deviceId);
    return changes;
  }

  /**
   * Add change to retry queue
   * @param {Object} change - Change to retry
   */
  addToRetryQueue(change) {
    const retryEntry = this.retryQueue.get(change.id) || {
      change,
      attempts: 0,
      nextRetry: Date.now()
    };

    retryEntry.attempts += 1;
    
    if (retryEntry.attempts <= this.MAX_RETRY_ATTEMPTS) {
      // Exponential backoff
      const delay = this.RETRY_BASE_DELAY_MS * Math.pow(2, retryEntry.attempts - 1);
      retryEntry.nextRetry = Date.now() + delay;
      
      this.retryQueue.set(change.id, retryEntry);
    } else {
      // Max attempts reached, log and discard
      logger.error(`Max retry attempts reached for change ${change.id}`);
      this.retryQueue.delete(change.id);
      this.emit('change_failed', change);
    }
  }

  /**
   * Process retry queue
   */
  async processRetryQueue() {
    const now = Date.now();
    const toRetry = [];

    for (const [changeId, entry] of this.retryQueue.entries()) {
      if (entry.nextRetry <= now) {
        toRetry.push(entry.change);
        this.retryQueue.delete(changeId);
      }
    }

    if (toRetry.length > 0) {
      // Re-queue for processing
      toRetry.forEach(change => {
        this.queueChange(change.userId, change);
      });
    }
  }

  /**
   * Check if two changes are duplicates
   * @param {Object} change1 - First change
   * @param {Object} change2 - Second change
   * @returns {boolean} True if duplicate
   */
  isDuplicateChange(change1, change2) {
    if (change1.type !== change2.type) return false;

    switch (change1.type) {
      case 'message':
        return change1.messageId === change2.messageId;
      case 'read':
        return change1.messageId === change2.messageId && 
               change1.deviceId === change2.deviceId;
      case 'device_status':
        return change1.deviceId === change2.deviceId;
      default:
        return false;
    }
  }

  /**
   * Optimize batch by deduplicating and merging changes
   * @param {Array} batch - Array of changes
   * @returns {Array} Optimized batch
   */
  optimizeBatch(batch) {
    const optimized = new Map();

    batch.forEach(change => {
      const key = this.getChangeKey(change);
      
      // Keep latest version of each unique change
      if (!optimized.has(key) || 
          change.timestamp > optimized.get(key).timestamp) {
        optimized.set(key, change);
      }
    });

    return Array.from(optimized.values());
  }

  /**
   * Get unique key for change
   * @param {Object} change - Change object
   * @returns {string} Unique key
   */
  getChangeKey(change) {
    switch (change.type) {
      case 'message':
        return `msg:${change.messageId}`;
      case 'read':
        return `read:${change.deviceId}:${change.messageId}`;
      case 'device_status':
        return `status:${change.deviceId}`;
      default:
        return `other:${change.id}`;
    }
  }

  /**
   * Create batches from array
   * @param {Array} items - Items to batch
   * @param {number} batchSize - Max batch size
   * @returns {Array} Array of batches
   */
  createBatches(items, batchSize) {
    const batches = [];
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push(items.slice(i, i + batchSize));
    }
    return batches;
  }

  /**
   * Clean up old queue entries
   */
  async cleanupOldEntries() {
    try {
      const cutoffTime = Date.now() - this.MAX_QUEUE_AGE_MS;
      let cleanedCount = 0;

      // Clean main queue
      for (const [userId, changes] of this.queue.entries()) {
        const filtered = Array.from(changes).filter(change => 
          new Date(change.timestamp).getTime() > cutoffTime
        );
        
        cleanedCount += changes.size - filtered.length;
        
        if (filtered.length === 0) {
          this.queue.delete(userId);
        } else {
          this.queue.set(userId, new Set(filtered));
        }
      }

      // Clean retry queue
      for (const [changeId, entry] of this.retryQueue.entries()) {
        if (new Date(entry.change.timestamp).getTime() <= cutoffTime) {
          this.retryQueue.delete(changeId);
          cleanedCount++;
        }
      }

      if (cleanedCount > 0) {
        logger.info(`Cleaned up ${cleanedCount} old queue entries`);
      }

    } catch (error) {
      logger.error('Cleanup error:', error);
    }
  }

  /**
   * Get queue statistics
   * @returns {Object} Queue stats
   */
  getStats() {
    return {
      mainQueue: {
        users: this.queue.size,
        totalChanges: Array.from(this.queue.values())
          .reduce((sum, changes) => sum + changes.size, 0)
      },
      retryQueue: this.retryQueue.size,
      offlineQueue: {
        devices: this.offlineQueue.size,
        totalChanges: Array.from(this.offlineQueue.values())
          .reduce((sum, changes) => sum + changes.length, 0)
      }
    };
  }
}

module.exports = new SyncQueue();