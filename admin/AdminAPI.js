// AdminAPI.js - Backend API client for admin operations
import io from 'socket.io-client';

class AdminAPI {
  constructor() {
    this.baseURL = process.env.REACT_APP_API_URL || 'http://localhost:3000';
    this.token = localStorage.getItem('adminToken');
    this.ws = null;
    this.cache = new Map();
    this.cacheTimeout = 5 * 60 * 1000; // 5 minutes
  }
  
  // Helper method for API requests
  async request(endpoint, options = {}) {
    const url = `${this.baseURL}/api/admin${endpoint}`;
    
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': this.token ? `Bearer ${this.token}` : '',
          ...options.headers
        }
      });
      
      if (response.status === 401) {
        // Token expired or invalid
        this.clearAuth();
        window.location.href = '/admin/login';
        throw new Error('Authentication failed');
      }
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({ message: 'Request failed' }));
        throw new Error(error.message || `HTTP ${response.status}`);
      }
      
      return await response.json();
    } catch (error) {
      console.error('API request failed:', error);
      throw error;
    }
  }
  
  // Set authentication token
  setAuthToken(token) {
    this.token = token;
    localStorage.setItem('adminToken', token);
  }
  
  // Clear authentication
  clearAuth() {
    this.token = null;
    localStorage.removeItem('adminToken');
  }
  
  // Connect WebSocket for real-time updates
  connectWebSocket() {
    if (this.ws && this.ws.connected) {
      return this.ws;
    }
    
    this.ws = io(`${this.baseURL}/admin`, {
      auth: {
        token: this.token
      },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5
    });
    
    this.ws.on('connect', () => {
      console.log('Admin WebSocket connected');
    });
    
    this.ws.on('disconnect', (reason) => {
      console.log('Admin WebSocket disconnected:', reason);
    });
    
    this.ws.on('error', (error) => {
      console.error('WebSocket error:', error);
    });
    
    return this.ws;
  }
  
  // Disconnect WebSocket
  disconnectWebSocket() {
    if (this.ws) {
      this.ws.disconnect();
      this.ws = null;
    }
  }
  
  // Cache helper methods
  getCacheKey(endpoint, params) {
    return `${endpoint}:${JSON.stringify(params)}`;
  }
  
  getFromCache(key) {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      return cached.data;
    }
    this.cache.delete(key);
    return null;
  }
  
  setCache(key, data) {
    this.cache.set(key, {
      data,
      timestamp: Date.now()
    });
  }
  
  // User Management APIs
  async getUsers(params = {}) {
    const cacheKey = this.getCacheKey('/users', params);
    const cached = this.getFromCache(cacheKey);
    if (cached) return cached;
    
    const queryParams = new URLSearchParams();
    if (params.search) queryParams.set('search', params.search);
    if (params.status) queryParams.set('status', params.status);
    if (params.deviceType) queryParams.set('deviceType', params.deviceType);
    if (params.dateRange) queryParams.set('dateRange', params.dateRange);
    if (params.sortBy) queryParams.set('sortBy', params.sortBy);
    if (params.sortOrder) queryParams.set('sortOrder', params.sortOrder);
    if (params.page) queryParams.set('page', params.page);
    if (params.limit) queryParams.set('limit', params.limit);
    
    const data = await this.request(`/users?${queryParams}`);
    this.setCache(cacheKey, data);
    return data;
  }
  
  async getUserDetails(userId) {
    return await this.request(`/users/${userId}`);
  }
  
  async suspendUser(userId, reason, duration) {
    this.cache.clear(); // Clear cache on mutation
    return await this.request(`/users/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason, duration })
    });
  }
  
  async deleteUser(userId) {
    this.cache.clear();
    return await this.request(`/users/${userId}`, {
      method: 'DELETE'
    });
  }
  
  async forceLogout(userId) {
    this.cache.clear();
    return await this.request(`/users/${userId}/logout`, {
      method: 'POST'
    });
  }
  
  // Analytics APIs
  async getAnalytics(params = {}) {
    const queryParams = new URLSearchParams();
    if (params.dateRange) queryParams.set('dateRange', params.dateRange);
    if (params.timezone) queryParams.set('timezone', params.timezone);
    if (params.includeRealtime) queryParams.set('includeRealtime', 'true');
    
    const data = await this.request(`/analytics?${queryParams}`);
    
    // Transform data for charts
    return {
      messagesPerHour: data.messagesPerHour || [],
      activeUsersPerHour: data.activeUsersPerHour || [],
      topConversations: data.topConversations || [],
      deviceDistribution: data.deviceDistribution || [],
      signupTrends: data.signupTrends || [],
      messageVolumeBySender: data.messageVolumeBySender || [],
      summary: {
        totalMessages: data.totalMessages || 0,
        totalUsers: data.totalUsers || 0,
        avgResponseTime: data.avgResponseTime || 0,
        peakHour: data.peakHour || null
      },
      notifications: data.notifications || []
    };
  }
  
  // Moderation APIs
  async getReports(params = {}) {
    const queryParams = new URLSearchParams();
    if (params.status) queryParams.set('status', params.status);
    if (params.type) queryParams.set('type', params.type);
    if (params.severity) queryParams.set('severity', params.severity);
    if (params.search) queryParams.set('search', params.search);
    
    const data = await this.request(`/reports?${queryParams}`);
    return {
      reports: data.reports || [],
      count: data.count || 0
    };
  }
  
  async getReportDetails(reportId) {
    return await this.request(`/reports/${reportId}`);
  }
  
  async moderateReport(reportId, action, reason) {
    return await this.request(`/reports/${reportId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ action, reason })
    });
  }
  
  // Export APIs
  async exportData(type, format, params = {}) {
    const queryParams = new URLSearchParams({
      format,
      ...params
    });
    
    const response = await fetch(`${this.baseURL}/api/admin/export/${type}?${queryParams}`, {
      headers: {
        'Authorization': `Bearer ${this.token}`
      }
    });
    
    if (!response.ok) {
      throw new Error('Export failed');
    }
    
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${type}-export-${new Date().toISOString().split('T')[0]}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }
  
  // Authentication APIs
  async login(email, password) {
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    
    if (data.token) {
      this.setAuthToken(data.token);
    }
    
    return data;
  }
  
  async logout() {
    try {
      await this.request('/auth/logout', { method: 'POST' });
    } finally {
      this.clearAuth();
      this.disconnectWebSocket();
    }
  }
  
  async getCurrentUser() {
    return await this.request('/auth/me');
  }
  
  async verifyToken() {
    try {
      return await this.request('/auth/verify');
    } catch {
      return null;
    }
  }
}

// Export singleton instance
export default new AdminAPI();