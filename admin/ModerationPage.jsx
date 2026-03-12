import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  AlertCircle,
  CheckCircle,
  XCircle,
  MessageSquare,
  User,
  Clock,
  ChevronRight,
  Shield,
  Ban,
  AlertTriangle,
  Eye,
  Check,
  X,
  FileText,
  Flag
} from 'lucide-react';
import { useAuth } from './AdminAuth';
import AdminAPI from './AdminAPI';

const ModerationPage = () => {
  const { user } = useAuth();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedReports, setSelectedReports] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    status: 'pending',
    type: 'all',
    severity: 'all'
  });
  const [showDetails, setShowDetails] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  
  // Fetch reports
  const fetchReports = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const response = await AdminAPI.getReports({
        status: filters.status !== 'all' ? filters.status : undefined,
        type: filters.type !== 'all' ? filters.type : undefined,
        severity: filters.severity !== 'all' ? filters.severity : undefined,
        search: searchTerm
      });
      
      setReports(response.reports || []);
    } catch (err) {
      console.error('Failed to fetch reports:', err);
      setError('Failed to load moderation queue');
    } finally {
      setLoading(false);
    }
  }, [filters, searchTerm]);
  
  useEffect(() => {
    fetchReports();
    
    // Set up WebSocket for real-time updates
    const ws = AdminAPI.connectWebSocket();
    
    ws.on('new-report', (report) => {
      setReports(prev => [report, ...prev]);
    });
    
    ws.on('report-updated', (updatedReport) => {
      setReports(prev => 
        prev.map(r => r.id === updatedReport.id ? updatedReport : r)
      );
    });
    
    return () => {
      ws.disconnect();
    };
  }, [fetchReports]);
  
  // Handle moderation actions
  const handleModerateReport = async (reportId, action, reason = '') => {
    try {
      setActionLoading(true);
      
      await AdminAPI.moderateReport(reportId, action, reason);
      
      // Update local state
      if (action === 'approve' || action === 'dismiss') {
        setReports(prev => prev.map(r => 
          r.id === reportId ? { ...r, status: 'resolved' } : r
        ));
      } else if (action === 'remove') {
        setReports(prev => prev.map(r => 
          r.id === reportId ? { ...r, status: 'removed' } : r
        ));
      }
      
      setConfirmAction(null);
    } catch (err) {
      console.error('Moderation action failed:', err);
      alert('Action failed. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };
  
  // Handle bulk actions
  const handleBulkAction = async (action) => {
    if (selectedReports.length === 0) return;
    
    try {
      setActionLoading(true);
      
      await Promise.all(
        selectedReports.map(id => 
          AdminAPI.moderateReport(id, action, 'Bulk moderation')
        )
      );
      
      await fetchReports();
      setSelectedReports([]);
    } catch (err) {
      console.error('Bulk action failed:', err);
      alert('Bulk action failed. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };
  
  // View report details
  const handleViewDetails = async (report) => {
    try {
      // Fetch full context if needed
      if (report.type === 'message' && !report.context) {
        const details = await AdminAPI.getReportDetails(report.id);
        setShowDetails(details);
      } else {
        setShowDetails(report);
      }
    } catch (err) {
      console.error('Failed to fetch report details:', err);
      setShowDetails(report);
    }
  };
  
  // Filter reports based on search
  const filteredReports = useMemo(() => {
    if (!searchTerm) return reports;
    
    const term = searchTerm.toLowerCase();
    return reports.filter(report => 
      report.id.toLowerCase().includes(term) ||
      report.reportedContent?.toLowerCase().includes(term) ||
      report.reportedUserId?.toLowerCase().includes(term)
    );
  }, [reports, searchTerm]);
  
  const SeverityBadge = ({ severity }) => {
    const colors = {
      low: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
      medium: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200',
      high: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
      critical: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200'
    };
    
    return (
      <span className={`px-2 py-1 text-xs font-medium rounded-full ${colors[severity] || colors.medium}`}>
        {severity}
      </span>
    );
  };
  
  const StatusBadge = ({ status }) => {
    const config = {
      pending: { color: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200', icon: Clock },
      reviewing: { color: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200', icon: Eye },
      resolved: { color: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200', icon: CheckCircle },
      removed: { color: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200', icon: XCircle }
    };
    
    const { color, icon: Icon } = config[status] || config.pending;
    
    return (
      <span className={`px-2 py-1 text-xs font-medium rounded-full inline-flex items-center gap-1 ${color}`}>
        <Icon className="w-3 h-3" />
        {status}
      </span>
    );
  };
  
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 lg:p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Moderation Queue</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Review and moderate reported content and users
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
                  placeholder="Search by report ID, content, or user ID..."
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
              <option value="pending">Pending</option>
              <option value="reviewing">Reviewing</option>
              <option value="resolved">Resolved</option>
              <option value="removed">Removed</option>
            </select>
            
            {/* Severity Filter */}
            <select
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              value={filters.severity}
              onChange={(e) => setFilters({ ...filters, severity: e.target.value })}
            >
              <option value="all">All Severity</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
          
          {/* Bulk Actions */}
          {selectedReports.length > 0 && (
            <div className="mt-4 flex items-center gap-4">
              <span className="text-sm text-gray-600 dark:text-gray-400">
                {selectedReports.length} reports selected
              </span>
              <button
                onClick={() => handleBulkAction('approve')}
                className="px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg
                  hover:bg-green-700 focus:ring-2 focus:ring-green-500"
                disabled={actionLoading}
              >
                Approve All
              </button>
              <button
                onClick={() => handleBulkAction('remove')}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg
                  hover:bg-red-700 focus:ring-2 focus:ring-red-500"
                disabled={actionLoading}
              >
                Remove All
              </button>
            </div>
          )}
        </div>
        
        {/* Reports List */}
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg p-8 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
              <p className="mt-4 text-gray-600 dark:text-gray-400">Loading reports...</p>
            </div>
          ) : error ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg p-8 text-center">
              <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
              <p className="text-gray-600 dark:text-gray-400">{error}</p>
            </div>
          ) : filteredReports.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg p-8 text-center">
              <Shield className="w-12 h-12 text-green-500 mx-auto mb-4" />
              <p className="text-gray-600 dark:text-gray-400">No reports found</p>
            </div>
          ) : (
            filteredReports.map((report) => (
              <div
                key={report.id}
                className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6
                  hover:shadow-md transition-shadow duration-200"
              >
                <div className="flex items-start gap-4">
                  {/* Checkbox */}
                  <input
                    type="checkbox"
                    checked={selectedReports.includes(report.id)}
                    onChange={() => {
                      setSelectedReports(prev =>
                        prev.includes(report.id)
                          ? prev.filter(id => id !== report.id)
                          : [...prev, report.id]
                      );
                    }}
                    className="mt-1 rounded border-gray-300 dark:border-gray-600"
                  />
                  
                  {/* Report Content */}
                  <div className="flex-1">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          <StatusBadge status={report.status} />
                          <SeverityBadge severity={report.severity} />
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {new Date(report.createdAt).toLocaleString()}
                          </span>
                        </div>
                        
                        <div className="mb-2">
                          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                            {report.type === 'message' ? (
                              <MessageSquare className="w-4 h-4" />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                            <span>
                              {report.type === 'message' ? 'Message Report' : 'User Report'}
                            </span>
                            <ChevronRight className="w-3 h-3" />
                            <span>{report.reason}</span>
                          </div>
                        </div>
                        
                        <p className="text-gray-900 dark:text-white mb-2">
                          {report.reportedContent || report.reportedUsername || 'No content available'}
                        </p>
                        
                        <div className="flex items-center gap-4 text-sm text-gray-600 dark:text-gray-400">
                          <span>
                            <Flag className="w-3 h-3 inline mr-1" />
                            Reported by: {report.reporterEmail || 'Anonymous'}
                          </span>
                          {report.reportedUserId && (
                            <span>
                              <User className="w-3 h-3 inline mr-1" />
                              User: {report.reportedUserId}
                            </span>
                          )}
                        </div>
                      </div>
                      
                      {/* Actions */}
                      <div className="flex items-center gap-2 ml-4">
                        <button
                          onClick={() => handleViewDetails(report)}
                          className="p-2 text-gray-600 hover:text-gray-900 dark:text-gray-400 
                            dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        
                        {report.status === 'pending' && (
                          <>
                            <button
                              onClick={() => setConfirmAction({ report, action: 'approve' })}
                              className="p-2 text-green-600 hover:text-green-700 rounded-lg 
                                hover:bg-green-50 dark:hover:bg-green-900/20"
                              title="Approve"
                              disabled={actionLoading}
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmAction({ report, action: 'remove' })}
                              className="p-2 text-red-600 hover:text-red-700 rounded-lg 
                                hover:bg-red-50 dark:hover:bg-red-900/20"
                              title="Remove Content"
                              disabled={actionLoading}
                            >
                              <X className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmAction({ report, action: 'warn' })}
                              className="p-2 text-orange-600 hover:text-orange-700 rounded-lg 
                                hover:bg-orange-50 dark:hover:bg-orange-900/20"
                              title="Warn User"
                              disabled={actionLoading}
                            >
                              <AlertTriangle className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmAction({ report, action: 'suspend' })}
                              className="p-2 text-red-600 hover:text-red-700 rounded-lg 
                                hover:bg-red-50 dark:hover:bg-red-900/20"
                              title="Suspend User"
                              disabled={actionLoading}
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      
      {/* Details Modal */}
      {showDetails && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-2xl w-full max-h-[80vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Report Details
            </h3>
            
            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Report ID</p>
                <p className="font-medium text-gray-900 dark:text-white">{showDetails.id}</p>
              </div>
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Status</p>
                <StatusBadge status={showDetails.status} />
              </div>
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Severity</p>
                <SeverityBadge severity={showDetails.severity} />
              </div>
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Reason</p>
                <p className="font-medium text-gray-900 dark:text-white">{showDetails.reason}</p>
              </div>
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Reported Content</p>
                <div className="mt-2 p-4 bg-gray-100 dark:bg-gray-700 rounded-lg">
                  <p className="text-gray-900 dark:text-white whitespace-pre-wrap">
                    {showDetails.reportedContent || 'No content available'}
                  </p>
                </div>
              </div>
              
              {showDetails.context && (
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">Message Context</p>
                  <div className="mt-2 space-y-2">
                    {showDetails.context.map((msg, idx) => (
                      <div 
                        key={idx} 
                        className={`p-3 rounded-lg ${
                          msg.id === showDetails.reportedMessageId
                            ? 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'
                            : 'bg-gray-50 dark:bg-gray-700'
                        }`}
                      >
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          {msg.senderEmail}
                        </p>
                        <p className="text-gray-700 dark:text-gray-300">{msg.content}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          {new Date(msg.timestamp).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Reporter</p>
                <p className="font-medium text-gray-900 dark:text-white">
                  {showDetails.reporterEmail || 'Anonymous'}
                </p>
              </div>
              
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Reported At</p>
                <p className="font-medium text-gray-900 dark:text-white">
                  {new Date(showDetails.createdAt).toLocaleString()}
                </p>
              </div>
            </div>
            
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowDetails(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200
                  bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Confirm {confirmAction.action}
            </h3>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              Are you sure you want to {confirmAction.action} this report?
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200
                  bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={() => handleModerateReport(
                  confirmAction.report.id,
                  confirmAction.action,
                  `${confirmAction.action} by ${user.email}`
                )}
                disabled={actionLoading}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg
                  hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
              >
                {actionLoading ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ModerationPage;