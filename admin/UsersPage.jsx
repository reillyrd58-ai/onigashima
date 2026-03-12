import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  Download, 
  MoreVertical,
  UserX,
  LogOut,
  MessageSquare,
  Eye,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  AlertCircle,
  Smartphone,
  Monitor,
  Calendar
} from 'lucide-react';
import { useAuth } from './AdminAuth';
import AdminAPI from './AdminAPI';

const UsersPage = () => {
  const { role } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    status: 'all',
    deviceType: 'all',
    dateRange: '7d'
  });
  const [sortBy, setSortBy] = useState({ field: 'createdAt', order: 'desc' });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [showUserDetails, setShowUserDetails] = useState(null);
  const [showConfirmDialog, setShowConfirmDialog] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  
  const USERS_PER_PAGE = 50;
  
  // Fetch users with filters
  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const response = await AdminAPI.getUsers({
        search: searchTerm,
        status: filters.status !== 'all' ? filters.status : undefined,
        deviceType: filters.deviceType !== 'all' ? filters.deviceType : undefined,
        dateRange: filters.dateRange,
        sortBy: sortBy.field,
        sortOrder: sortBy.order,
        page: currentPage,
        limit: USERS_PER_PAGE
      });
      
      setUsers(response.users || []);
      setTotalPages(Math.ceil(response.total / USERS_PER_PAGE));
    } catch (err) {
      console.error('Failed to fetch users:', err);
      setError('Failed to load users. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [searchTerm, filters, sortBy, currentPage]);
  
  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);
  
  // Handle sort
  const handleSort = (field) => {
    setSortBy(prev => ({
      field,
      order: prev.field === field && prev.order === 'asc' ? 'desc' : 'asc'
    }));
    setCurrentPage(1);
  };
  
  // Handle select all
  const handleSelectAll = () => {
    if (selectedUsers.length === users.length) {
      setSelectedUsers([]);
    } else {
      setSelectedUsers(users.map(u => u.id));
    }
  };
  
  // Handle individual selection
  const handleSelectUser = (userId) => {
    setSelectedUsers(prev => 
      prev.includes(userId) 
        ? prev.filter(id => id !== userId)
        : [...prev, userId]
    );
  };
  
  // Handle user actions
  const handleUserAction = async (action, userId, data = {}) => {
    try {
      setActionLoading(true);
      
      switch (action) {
        case 'suspend':
          await AdminAPI.suspendUser(userId, data.reason, data.duration);
          break;
        case 'delete':
          await AdminAPI.deleteUser(userId);
          break;
        case 'logout':
          await AdminAPI.forceLogout(userId);
          break;
        default:
          throw new Error('Unknown action');
      }
      
      // Refresh users list
      await fetchUsers();
      setShowConfirmDialog(null);
    } catch (err) {
      console.error('User action failed:', err);
      alert('Action failed. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };
  
  // Handle bulk actions
  const handleBulkAction = async (action) => {
    if (selectedUsers.length === 0) return;
    
    try {
      setActionLoading(true);
      
      if (action === 'export') {
        await AdminAPI.exportData('users', 'csv', { userIds: selectedUsers });
      } else if (action === 'suspend') {
        await Promise.all(
          selectedUsers.map(id => AdminAPI.suspendUser(id, 'Bulk suspension', 7))
        );
      }
      
      await fetchUsers();
      setSelectedUsers([]);
    } catch (err) {
      console.error('Bulk action failed:', err);
      alert('Bulk action failed. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };
  
  // View user details
  const handleViewDetails = async (userId) => {
    try {
      const details = await AdminAPI.getUserDetails(userId);
      setShowUserDetails(details);
    } catch (err) {
      console.error('Failed to fetch user details:', err);
      alert('Failed to load user details');
    }
  };
  
  const SortIcon = ({ field }) => {
    if (sortBy.field !== field) return null;
    return sortBy.order === 'asc' ? 
      <ChevronUp className="w-4 h-4" /> : 
      <ChevronDown className="w-4 h-4" />;
  };
  
  const StatusBadge = ({ status }) => {
    const colors = {
      active: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
      inactive: 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200',
      suspended: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
    };
    
    return (
      <span className={`px-2 py-1 text-xs font-medium rounded-full ${colors[status] || colors.inactive}`}>
        {status}
      </span>
    );
  };
  
  const DeviceIcon = ({ type }) => {
    switch (type) {
      case 'mobile':
        return <Smartphone className="w-4 h-4" />;
      case 'desktop':
        return <Monitor className="w-4 h-4" />;
      default:
        return <Monitor className="w-4 h-4" />;
    }
  };
  
  // Filter users based on search
  const filteredUsers = useMemo(() => {
    if (!searchTerm) return users;
    
    const term = searchTerm.toLowerCase();
    return users.filter(user => 
      user.email.toLowerCase().includes(term) ||
      user.username?.toLowerCase().includes(term) ||
      user.id.toLowerCase().includes(term)
    );
  }, [users, searchTerm]);
  
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 lg:p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">User Management</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Manage users, view details, and perform administrative actions
          </p>
        </div>
        
        {/* Filters and Search */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {/* Search */}
            <div className="md:col-span-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by email, username, or ID..."
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                    focus:ring-2 focus:ring-blue-500 focus:border-blue-500
                    bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
            
            {/* Status Filter */}
            <select
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
            </select>
            
            {/* Device Type Filter */}
            <select
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              value={filters.deviceType}
              onChange={(e) => setFilters({ ...filters, deviceType: e.target.value })}
            >
              <option value="all">All Devices</option>
              <option value="mobile">Mobile</option>
              <option value="desktop">Desktop</option>
            </select>
          </div>
          
          {/* Bulk Actions */}
          {selectedUsers.length > 0 && (
            <div className="mt-4 flex items-center gap-4">
              <span className="text-sm text-gray-600 dark:text-gray-400">
                {selectedUsers.length} users selected
              </span>
              <button
                onClick={() => handleBulkAction('suspend')}
                className="px-4 py-2 text-sm font-medium text-white bg-orange-600 rounded-lg
                  hover:bg-orange-700 focus:ring-2 focus:ring-orange-500"
                disabled={actionLoading}
              >
                Suspend Selected
              </button>
              <button
                onClick={() => handleBulkAction('export')}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200
                  bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                disabled={actionLoading}
              >
                <Download className="w-4 h-4 mr-2 inline" />
                Export CSV
              </button>
            </div>
          )}
        </div>
        
        {/* Users Table */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-8 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
              <p className="mt-4 text-gray-600 dark:text-gray-400">Loading users...</p>
            </div>
          ) : error ? (
            <div className="p-8 text-center">
              <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
              <p className="text-gray-600 dark:text-gray-400">{error}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-gray-700">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      <input
                        type="checkbox"
                        checked={selectedUsers.length === filteredUsers.length && filteredUsers.length > 0}
                        onChange={handleSelectAll}
                        className="rounded border-gray-300 dark:border-gray-600"
                      />
                    </th>
                    <th 
                      className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider cursor-pointer"
                      onClick={() => handleSort('email')}
                    >
                      <div className="flex items-center">
                        User
                        <SortIcon field="email" />
                      </div>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Devices
                    </th>
                    <th 
                      className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider cursor-pointer"
                      onClick={() => handleSort('lastActive')}
                    >
                      <div className="flex items-center">
                        Last Active
                        <SortIcon field="lastActive" />
                      </div>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                  {filteredUsers.map((user) => (
                    <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={selectedUsers.includes(user.id)}
                          onChange={() => handleSelectUser(user.id)}
                          className="rounded border-gray-300 dark:border-gray-600"
                        />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div>
                          <div className="text-sm font-medium text-gray-900 dark:text-white">
                            {user.email}
                          </div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">
                            ID: {user.id}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <StatusBadge status={user.status} />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {user.devices?.map((device, idx) => (
                            <DeviceIcon key={idx} type={device} />
                          ))}
                          <span className="text-sm text-gray-600 dark:text-gray-400">
                            ({user.deviceCount || 1})
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
                        {new Date(user.lastActive).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleViewDetails(user.id)}
                            className="p-1 text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                            title="View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setShowConfirmDialog({ action: 'logout', user })}
                            className="p-1 text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                            title="Force Logout"
                          >
                            <LogOut className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setShowConfirmDialog({ action: 'suspend', user })}
                            className="p-1 text-orange-600 hover:text-orange-700"
                            title="Suspend User"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                          {role === 'super_admin' && (
                            <button
                              onClick={() => setShowConfirmDialog({ action: 'delete', user })}
                              className="p-1 text-red-600 hover:text-red-700"
                              title="Delete User"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          
          {/* Pagination */}
          {!loading && !error && totalPages > 1 && (
            <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  Page {currentPage} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1 text-sm border rounded-lg disabled:opacity-50
                      border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1 text-sm border rounded-lg disabled:opacity-50
                      border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Confirmation Dialog */}
      {showConfirmDialog && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Confirm {showConfirmDialog.action}
            </h3>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              Are you sure you want to {showConfirmDialog.action} user {showConfirmDialog.user.email}?
              {showConfirmDialog.action === 'delete' && ' This action cannot be undone.'}
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowConfirmDialog(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200
                  bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={() => handleUserAction(showConfirmDialog.action, showConfirmDialog.user.id)}
                disabled={actionLoading}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg
                  hover:bg-red-700 focus:ring-2 focus:ring-red-500 disabled:opacity-50"
              >
                {actionLoading ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* User Details Modal */}
      {showUserDetails && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-2xl w-full max-h-[80vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              User Details
            </h3>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Email</p>
                <p className="font-medium text-gray-900 dark:text-white">{showUserDetails.email}</p>
              </div>
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Status</p>
                <StatusBadge status={showUserDetails.status} />
              </div>
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Created At</p>
                <p className="font-medium text-gray-900 dark:text-white">
                  {new Date(showUserDetails.createdAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Last Active</p>
                <p className="font-medium text-gray-900 dark:text-white">
                  {new Date(showUserDetails.lastActive).toLocaleString()}
                </p>
              </div>
              {showUserDetails.devices && (
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Devices</p>
                  <div className="space-y-2">
                    {showUserDetails.devices.map((device, idx) => (
                      <div key={idx} className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                        <DeviceIcon type={device.type} />
                        <span className="text-sm text-gray-900 dark:text-white">{device.name}</span>
                        <span className="text-xs text-gray-600 dark:text-gray-400">
                          Last seen: {new Date(device.lastSeen).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowUserDetails(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200
                  bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UsersPage;