import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Line, Bar } from 'recharts';
import { 
  Users, 
  MessageSquare, 
  Activity, 
  AlertCircle,
  Menu,
  X,
  Moon,
  Sun,
  Bell,
  Settings,
  LogOut,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { useAuth } from './AdminAuth';
import AdminAPI from './AdminAPI';

const Dashboard = () => {
  const { user, logout, role } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => 
    localStorage.getItem('adminDarkMode') === 'true'
  );
  const [stats, setStats] = useState({
    activeUsers: 0,
    messagesToday: 0,
    systemHealth: { uptime: 0, apiLatency: 0 },
    pendingModeration: 0
  });
  const [messagesTrend, setMessagesTrend] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notifications, setNotifications] = useState([]);
  
  // Toggle dark mode
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('adminDarkMode', 'true');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('adminDarkMode', 'false');
    }
  }, [darkMode]);
  
  // Fetch dashboard data
  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const [analyticsData, moderationData] = await Promise.all([
        AdminAPI.getAnalytics({ range: '24h' }),
        AdminAPI.getReports({ status: 'pending' })
      ]);
      
      setStats({
        activeUsers: analyticsData.activeUsers || 0,
        messagesToday: analyticsData.messagesToday || 0,
        systemHealth: {
          uptime: analyticsData.systemHealth?.uptime || 99.9,
          apiLatency: analyticsData.systemHealth?.apiLatency || 45
        },
        pendingModeration: moderationData.count || 0
      });
      
      setMessagesTrend(analyticsData.messagesTrend || []);
      setNotifications(analyticsData.notifications || []);
    } catch (err) {
      console.error('Dashboard data fetch error:', err);
      setError('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, []);
  
  useEffect(() => {
    fetchDashboardData();
    
    // Set up WebSocket for real-time updates
    const ws = AdminAPI.connectWebSocket();
    
    ws.on('stats-update', (data) => {
      setStats(prevStats => ({ ...prevStats, ...data }));
    });
    
    ws.on('new-report', () => {
      setStats(prevStats => ({
        ...prevStats,
        pendingModeration: prevStats.pendingModeration + 1
      }));
    });
    
    // Refresh every 30 seconds
    const interval = setInterval(fetchDashboardData, 30000);
    
    return () => {
      ws.disconnect();
      clearInterval(interval);
    };
  }, [fetchDashboardData]);
  
  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };
  
  const StatCard = ({ title, value, icon: Icon, trend, link, color = 'blue' }) => (
    <Link
      to={link}
      className={`
        block p-6 bg-white dark:bg-gray-800 rounded-lg shadow-md
        hover:shadow-lg transition-all duration-200 transform hover:-translate-y-1
        border border-gray-200 dark:border-gray-700
      `}
    >
      <div className="flex items-center justify-between mb-4">
        <div className={`p-3 bg-${color}-100 dark:bg-${color}-900 rounded-lg`}>
          <Icon className={`w-6 h-6 text-${color}-600 dark:text-${color}-400`} />
        </div>
        {trend !== undefined && (
          <div className={`flex items-center text-sm ${trend >= 0 ? 'text-green-600' : 'text-red-600'}`}>
            {trend >= 0 ? <TrendingUp className="w-4 h-4 mr-1" /> : <TrendingDown className="w-4 h-4 mr-1" />}
            {Math.abs(trend)}%
          </div>
        )}
      </div>
      <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-1">
        {loading ? '...' : value.toLocaleString()}
      </h3>
      <p className="text-sm text-gray-600 dark:text-gray-400">{title}</p>
    </Link>
  );
  
  const navItems = [
    { name: 'Dashboard', icon: Activity, path: '/admin', show: true },
    { name: 'Users', icon: Users, path: '/admin/users', show: true },
    { name: 'Analytics', icon: TrendingUp, path: '/admin/analytics', show: role !== 'moderator' },
    { name: 'Moderation', icon: AlertCircle, path: '/admin/moderation', show: true },
    { name: 'Settings', icon: Settings, path: '/admin/settings', show: role === 'super_admin' }
  ].filter(item => item.show);
  
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700">
        <div className="px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center">
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="md:hidden p-2 rounded-md text-gray-400 hover:text-gray-500"
              >
                {sidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
              <h1 className="ml-2 text-xl font-semibold text-gray-900 dark:text-white">
                Admin Dashboard
              </h1>
            </div>
            
            <div className="flex items-center space-x-4">
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
                aria-label="Toggle dark mode"
              >
                {darkMode ? (
                  <Sun className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                ) : (
                  <Moon className="w-5 h-5 text-gray-600" />
                )}
              </button>
              
              <div className="relative">
                <button className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 relative">
                  <Bell className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                  {notifications.length > 0 && (
                    <span className="absolute top-0 right-0 w-2 h-2 bg-red-500 rounded-full"></span>
                  )}
                </button>
              </div>
              
              <div className="flex items-center space-x-3">
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  {user?.email}
                </span>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
                  aria-label="Logout"
                >
                  <LogOut className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>
      
      <div className="flex h-[calc(100vh-4rem)]">
        {/* Sidebar */}
        <aside className={`
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
          md:translate-x-0 fixed md:relative z-30 w-64 h-full
          bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700
          transition-transform duration-200 ease-in-out
        `}>
          <nav className="p-4 space-y-1">
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`
                  flex items-center px-4 py-3 text-sm font-medium rounded-lg
                  transition-colors duration-150
                  ${window.location.pathname === item.path
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-200'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                  }
                `}
              >
                <item.icon className="w-5 h-5 mr-3" />
                {item.name}
              </Link>
            ))}
          </nav>
          
          <div className="absolute bottom-4 left-4 right-4">
            <div className="p-4 bg-gray-100 dark:bg-gray-700 rounded-lg">
              <p className="text-xs text-gray-600 dark:text-gray-400 mb-1">
                System Health
              </p>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                Uptime: {stats.systemHealth.uptime}%
              </p>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                API Latency: {stats.systemHealth.apiLatency}ms
              </p>
            </div>
          </div>
        </aside>
        
        {/* Overlay for mobile sidebar */}
        {sidebarOpen && (
          <div
            className="md:hidden fixed inset-0 z-20 bg-black bg-opacity-50"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        
        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-8">
          {error && (
            <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
            </div>
          )}
          
          {/* Stats Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            <StatCard
              title="Active Users"
              value={stats.activeUsers}
              icon={Users}
              trend={12}
              link="/admin/users"
              color="blue"
            />
            <StatCard
              title="Messages Today"
              value={stats.messagesToday}
              icon={MessageSquare}
              trend={-5}
              link="/admin/analytics"
              color="green"
            />
            <StatCard
              title="System Health"
              value={`${stats.systemHealth.uptime}%`}
              icon={Activity}
              link="/admin/settings"
              color="purple"
            />
            <StatCard
              title="Pending Moderation"
              value={stats.pendingModeration}
              icon={AlertCircle}
              link="/admin/moderation"
              color="red"
            />
          </div>
          
          {/* Messages Trend Chart */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-6 border border-gray-200 dark:border-gray-700">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Messages Trend (Last 24 Hours)
            </h2>
            <div className="h-64">
              {loading ? (
                <div className="flex items-center justify-center h-full">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                </div>
              ) : messagesTrend.length > 0 ? (
                <div className="text-gray-500 dark:text-gray-400 text-sm">
                  {/* Chart would be rendered here with Recharts */}
                  <p className="text-center pt-20">Messages trend visualization</p>
                </div>
              ) : (
                <p className="text-center text-gray-500 dark:text-gray-400 pt-20">
                  No data available
                </p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default Dashboard;