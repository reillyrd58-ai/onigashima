const express = require('express');
const router = express.Router();
const searchService = require('../search-service');
const savedSearchService = require('../saved-searches-service');
const authMiddleware = require('../middleware/auth');

// Apply authentication middleware to all search routes
router.use(authMiddleware);

/**
 * POST /search
 * Perform full-text search with optional filters
 */
router.post('/search', async (req, res) => {
  try {
    const {
      query,
      filters,
      limit = 20,
      offset = 0
    } = req.body;

    // Validate input
    if (limit < 1 || limit > 100) {
      return res.status(400).json({
        error: 'Invalid limit. Must be between 1 and 100'
      });
    }

    if (offset < 0) {
      return res.status(400).json({
        error: 'Invalid offset. Must be non-negative'
      });
    }

    // Validate filters if provided
    if (filters) {
      if (filters.dateFrom && isNaN(Date.parse(filters.dateFrom))) {
        return res.status(400).json({
          error: 'Invalid dateFrom format'
        });
      }

      if (filters.dateTo && isNaN(Date.parse(filters.dateTo))) {
        return res.status(400).json({
          error: 'Invalid dateTo format'
        });
      }

      if (filters.unread !== undefined && typeof filters.unread !== 'boolean') {
        return res.status(400).json({
          error: 'Invalid unread filter. Must be boolean'
        });
      }
    }

    // Perform search
    const results = await searchService.search({
      query,
      filters,
      limit,
      offset,
      userId: req.user.id
    });

    res.json(results);
  } catch (error) {
    console.error('Search endpoint error:', error);
    res.status(500).json({
      error: 'Search failed',
      message: error.message
    });
  }
});

/**
 * POST /search/saved
 * Create a new saved search
 */
router.post('/search/saved', async (req, res) => {
  try {
    const { name, query, filters } = req.body;

    // Validate input
    if (!name || name.trim().length === 0) {
      return res.status(400).json({
        error: 'Search name is required'
      });
    }

    if (name.length > 50) {
      return res.status(400).json({
        error: 'Search name must be 50 characters or less'
      });
    }

    if (!query && !filters) {
      return res.status(400).json({
        error: 'Either query or filters must be provided'
      });
    }

    const savedSearch = await savedSearchService.create({
      userId: req.user.id,
      name,
      query,
      filters
    });

    res.status(201).json({
      searchId: savedSearch.id,
      name: savedSearch.name,
      createdAt: savedSearch.created_at
    });
  } catch (error) {
    console.error('Save search error:', error);
    
    if (error.message.includes('Maximum saved searches')) {
      return res.status(400).json({
        error: error.message
      });
    }

    res.status(500).json({
      error: 'Failed to save search',
      message: error.message
    });
  }
});

/**
 * GET /search/saved
 * List all saved searches for the current user
 */
router.get('/search/saved', async (req, res) => {
  try {
    const savedSearches = await savedSearchService.list(req.user.id);

    res.json(savedSearches.map(search => ({
      searchId: search.id,
      name: search.name,
      query: search.query,
      filters: search.filters,
      createdAt: search.created_at,
      lastUsedAt: search.last_used_at,
      useCount: search.use_count
    })));
  } catch (error) {
    console.error('List saved searches error:', error);
    res.status(500).json({
      error: 'Failed to list saved searches',
      message: error.message
    });
  }
});

/**
 * GET /search/saved/:searchId
 * Execute a saved search
 */
router.get('/search/saved/:searchId', async (req, res) => {
  try {
    const { searchId } = req.params;
    const { limit = 20, offset = 0 } = req.query;

    // Get saved search
    const savedSearch = await savedSearchService.get(searchId, req.user.id);

    if (!savedSearch) {
      return res.status(404).json({
        error: 'Saved search not found'
      });
    }

    // Update usage stats
    await savedSearchService.updateUsage(searchId);

    // Execute the saved search
    const results = await searchService.search({
      query: savedSearch.query,
      filters: savedSearch.filters,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
      userId: req.user.id
    });

    res.json(results);
  } catch (error) {
    console.error('Execute saved search error:', error);
    res.status(500).json({
      error: 'Failed to execute saved search',
      message: error.message
    });
  }
});

/**
 * DELETE /search/saved/:searchId
 * Delete a saved search
 */
router.delete('/search/saved/:searchId', async (req, res) => {
  try {
    const { searchId } = req.params;

    const deleted = await savedSearchService.delete(searchId, req.user.id);

    if (!deleted) {
      return res.status(404).json({
        error: 'Saved search not found'
      });
    }

    res.status(204).send();
  } catch (error) {
    console.error('Delete saved search error:', error);
    res.status(500).json({
      error: 'Failed to delete saved search',
      message: error.message
    });
  }
});

/**
 * POST /search/index
 * Rebuild search indexes (admin only)
 */
router.post('/search/index', async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.isAdmin) {
      return res.status(403).json({
        error: 'Admin access required'
      });
    }

    // Set timeout for long operation
    res.setTimeout(300000); // 5 minutes

    const result = await searchService.index();

    res.json(result);
  } catch (error) {
    console.error('Index rebuild error:', error);
    res.status(500).json({
      error: 'Failed to rebuild indexes',
      message: error.message
    });
  }
});

/**
 * GET /search/suggestions
 * Get auto-complete suggestions based on partial query
 */
router.get('/search/suggestions', async (req, res) => {
  try {
    const { q } = req.query;

    if (!q || q.trim().length < 2) {
      return res.json([]);
    }

    const suggestions = await searchService.getSuggestions(q, req.user.id);

    res.json(suggestions);
  } catch (error) {
    console.error('Suggestions error:', error);
    res.status(500).json({
      error: 'Failed to get suggestions',
      message: error.message
    });
  }
});

module.exports = router;