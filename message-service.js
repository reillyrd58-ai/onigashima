// message-service.js
// Message service for CRUD operations, status tracking, and database queries
// Handles message creation, retrieval, status updates, and archival

class MessageService {
  constructor(db) {
    this.db = db;
    this.ARCHIVE_DAYS = 30;
  }

  async create(senderId, receiverId, content) {
    try {
      const result = await this.db.query(
        `INSERT INTO messages (sender_id, receiver_id, content, status, created_at)
         VALUES ($1, $2, $3, 'pending', NOW())
         RETURNING id, status, created_at`,
        [senderId, receiverId, content]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to create message');
      }

      return {
        id: result.rows[0].id,
        senderId,
        receiverId,
        content,
        status: result.rows[0].status,
        timestamp: result.rows[0].created_at
      };
    } catch (error) {
      console.error('Error creating message:', error);
      throw error;
    }
  }

  async list(deviceId, limit = 50, offset = 0) {
    try {
      const result = await this.db.query(
        `SELECT id, sender_id, receiver_id, content, status, created_at, read_at
         FROM messages
         WHERE (sender_id = $1 OR receiver_id = $1) AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [deviceId, limit, offset]
      );

      return result.rows.map(row => ({
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        content: row.content,
        status: row.status,
        timestamp: row.created_at,
        readAt: row.read_at
      }));
    } catch (error) {
      console.error('Error listing messages:', error);
      throw error;
    }
  }

  async listByConversation(deviceId, otherDeviceId, limit = 50, offset = 0) {
    try {
      const result = await this.db.query(
        `SELECT id, sender_id, receiver_id, content, status, created_at, read_at
         FROM messages
         WHERE ((sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1))
         AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT $3 OFFSET $4`,
        [deviceId, otherDeviceId, limit, offset]
      );

      return result.rows.map(row => ({
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        content: row.content,
        status: row.status,
        timestamp: row.created_at,
        readAt: row.read_at
      }));
    } catch (error) {
      console.error('Error listing conversation:', error);
      throw error;
    }
  }

  async updateStatus(messageId, status) {
    try {
      const validStatuses = ['pending', 'sent', 'delivered', 'read'];
      if (!validStatuses.includes(status)) {
        throw new Error(`Invalid status: ${status}`);
      }

      const updateFields = { status };
      if (status === 'read') {
        updateFields.readAt = 'NOW()';
      }

      const result = await this.db.query(
        `UPDATE messages 
         SET status = $1${status === 'read' ? ', read_at = NOW()' : ''}
         WHERE id = $2
         RETURNING id, status, read_at`,
        [status, messageId]
      );

      if (result.rows.length === 0) {
        throw new Error('Message not found');
      }

      return {
        id: result.rows[0].id,
        status: result.rows[0].status,
        readAt: result.rows[0].read_at
      };
    } catch (error) {
      console.error('Error updating message status:', error);
      throw error;
    }
  }

  async delete(messageId) {
    try {
      const result = await this.db.query(
        `UPDATE messages 
         SET deleted_at = NOW()
         WHERE id = $1
         RETURNING id`,
        [messageId]
      );

      if (result.rows.length === 0) {
        throw new Error('Message not found');
      }

      return { id: result.rows[0].id };
    } catch (error) {
      console.error('Error deleting message:', error);
      throw error;
    }
  }

  async archive() {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - this.ARCHIVE_DAYS);

      const result = await this.db.query(
        `UPDATE messages 
         SET deleted_at = NOW()
         WHERE created_at < $1 AND deleted_at IS NULL`,
        [cutoffDate]
      );

      console.log(`Archived ${result.rowCount} messages older than ${this.ARCHIVE_DAYS} days`);
      return { archivedCount: result.rowCount };
    } catch (error) {
      console.error('Error archiving messages:', error);
      throw error;
    }
  }

  async getUnread(deviceId) {
    try {
      const result = await this.db.query(
        `SELECT COUNT(*) as count
         FROM messages
         WHERE receiver_id = $1 AND status != 'read' AND deleted_at IS NULL`,
        [deviceId]
      );

      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      console.error('Error getting unread count:', error);
      throw error;
    }
  }

  async markAsRead(deviceId) {
    try {
      const result = await this.db.query(
        `UPDATE messages
         SET status = 'read', read_at = NOW()
         WHERE receiver_id = $1 AND status != 'read'
         RETURNING id`,
        [deviceId]
      );

      return { updatedCount: result.rowCount };
    } catch (error) {
      console.error('Error marking messages as read:', error);
      throw error;
    }
  }

  async getConversationList(deviceId) {
    try {
      const result = await this.db.query(
        `SELECT DISTINCT 
           CASE WHEN sender_id = $1 THEN receiver_id ELSE sender_id END as other_device_id,
           MAX(created_at) as last_message_time,
           (SELECT content FROM messages m2 
            WHERE (m2.sender_id = m1.sender_id AND m2.receiver_id = m1.receiver_id 
                   OR m2.sender_id = m1.receiver_id AND m2.receiver_id = m1.sender_id)
            AND m2.deleted_at IS NULL
            ORDER BY m2.created_at DESC LIMIT 1) as last_content
         FROM messages m1
         WHERE (sender_id = $1 OR receiver_id = $1) AND deleted_at IS NULL
         GROUP BY other_device_id
         ORDER BY last_message_time DESC`,
        [deviceId]
      );

      return result.rows.map(row => ({
        otherDeviceId: row.other_device_id,
        lastMessageTime: row.last_message_time,
        lastContent: row.last_content
      }));
    } catch (error) {
      console.error('Error getting conversation list:', error);
      throw error;
    }
  }
}

module.exports = MessageService;
