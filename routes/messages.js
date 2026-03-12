// routes/messages.js
// Express routes for message operations with WebSocket support
// Endpoints: POST /messages, GET /messages/:deviceId, PUT /messages/:id/status, DELETE /messages/:id

const express = require('express');
const router = express.Router();

module.exports = (MessageService, authenticateToken) => {
  // POST /messages - Send message
  router.post('/', authenticateToken, async (req, res) => {
    try {
      const { receiverId, content } = req.body;
      const senderId = req.user.deviceId;

      if (!receiverId || !content) {
        return res.status(400).json({ error: 'receiverId and content required' });
      }

      if (content.length > 10000) {
        return res.status(400).json({ error: 'Message too long (max 10000 characters)' });
      }

      const message = await MessageService.create(senderId, receiverId, content);

      res.status(201).json({
        id: message.id,
        status: message.status,
        timestamp: message.timestamp
      });
    } catch (error) {
      console.error('Error sending message:', error);
      res.status(500).json({ error: 'Failed to send message' });
    }
  });

  // GET /messages/:deviceId - Get message history
  router.get('/:deviceId', authenticateToken, async (req, res) => {
    try {
      const { deviceId } = req.params;
      const { limit = 50, offset = 0, otherDeviceId } = req.query;

      const parsedLimit = Math.min(parseInt(limit, 10) || 50, 500);
      const parsedOffset = parseInt(offset, 10) || 0;

      let messages;
      if (otherDeviceId) {
        messages = await MessageService.listByConversation(
          deviceId,
          otherDeviceId,
          parsedLimit,
          parsedOffset
        );
      } else {
        messages = await MessageService.list(deviceId, parsedLimit, parsedOffset);
      }

      res.json({ messages, limit: parsedLimit, offset: parsedOffset });
    } catch (error) {
      console.error('Error fetching messages:', error);
      res.status(500).json({ error: 'Failed to fetch messages' });
    }
  });

  // PUT /messages/:id/status - Update message status
  router.put('/:id/status', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!status) {
        return res.status(400).json({ error: 'status required' });
      }

      const message = await MessageService.updateStatus(id, status);

      res.json({
        id: message.id,
        status: message.status,
        readAt: message.readAt
      });
    } catch (error) {
      console.error('Error updating message status:', error);
      res.status(error.message.includes('Invalid status') ? 400 : 500).json({
        error: error.message
      });
    }
  });

  // DELETE /messages/:id - Delete message (soft delete)
  router.delete('/:id', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const result = await MessageService.delete(id);

      res.json({ success: true, id: result.id });
    } catch (error) {
      console.error('Error deleting message:', error);
      res.status(error.message.includes('not found') ? 404 : 500).json({
        error: error.message
      });
    }
  });

  // GET /messages/:deviceId/unread - Get unread count
  router.get('/:deviceId/unread', authenticateToken, async (req, res) => {
    try {
      const { deviceId } = req.params;
      const unreadCount = await MessageService.getUnread(deviceId);

      res.json({ unreadCount });
    } catch (error) {
      console.error('Error getting unread count:', error);
      res.status(500).json({ error: 'Failed to get unread count' });
    }
  });

  // POST /messages/:deviceId/mark-read - Mark all messages as read
  router.post('/:deviceId/mark-read', authenticateToken, async (req, res) => {
    try {
      const { deviceId } = req.params;
      const result = await MessageService.markAsRead(deviceId);

      res.json({ updatedCount: result.updatedCount });
    } catch (error) {
      console.error('Error marking messages as read:', error);
      res.status(500).json({ error: 'Failed to mark messages as read' });
    }
  });

  // GET /messages/:deviceId/conversations - Get conversation list
  router.get('/:deviceId/conversations', authenticateToken, async (req, res) => {
    try {
      const { deviceId } = req.params;
      const conversations = await MessageService.getConversationList(deviceId);

      res.json({ conversations });
    } catch (error) {
      console.error('Error getting conversations:', error);
      res.status(500).json({ error: 'Failed to get conversations' });
    }
  });

  return router;
};
