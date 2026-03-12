# Onigashima Week 6 - Production Documentation

## Table of Contents

1. [Overview](#overview)
2. [Features Summary](#features-summary)
3. [API Documentation](#api-documentation)
4. [Database Schema](#database-schema)
5. [Deployment](#deployment)
6. [Configuration](#configuration)
7. [Testing](#testing)
8. [Performance](#performance)
9. [Security](#security)
10. [Monitoring](#monitoring)
11. [Troubleshooting](#troubleshooting)
12. [Contributing](#contributing)

## 1. Overview

Onigashima Week 6 represents the complete MVP implementation of a secure, multi-device messaging platform with advanced search, real-time sync, and end-to-end encryption.

### Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Web Client    │────▶│   Load Balancer  │────▶│  API Gateway    │
└─────────────────┘     └──────────────────┘     └─────────────────┘
                                                           │
                              ┌────────────────────────────┼────────────────────────────┐
                              │                            │                            │
                        ┌─────▼─────┐              ┌──────▼──────┐            ┌────────▼────────┐
                        │  Auth     │              │   Search    │            │     Admin       │
                        │  Service  │              │   Service   │            │   Dashboard     │
                        └───────────┘              └─────────────┘            └─────────────────┘
                              │                            │                            │
                              │      ┌─────────────────────┼────────────────┐          │
                              │      │                     │                │          │
                        ┌─────▼──────▼───┐         ┌──────▼──────┐   ┌─────▼──────┐  │
                        │   PostgreSQL   │         │    Redis    │   │   Stripe   │  │
                        │   (Primary)    │         │   (Cache)   │   │ (Payments) │  │
                        └────────────────┘         └─────────────┘   └────────────┘  │
                              │                                                       │
                        ┌─────▼─────┐              ┌──────────────┐                  │
                        │  Crypto   │              │  Device Sync │◀─────────────────┘
                        │  Service  │              │   Service    │
                        └───────────┘              └──────────────┘
                                                          │
                                                   ┌──────▼──────┐
                                                   │  WebSocket  │
                                                   │   Server    │
                                                   └─────────────┘
```

### File Structure

```
onigashima/
├── index.js                  # Main entry point
├── app.js                    # Express app setup
├── package.json              # Dependencies
├── .env.example              # Environment template
├── services/
│   ├── search-service.js     # Full-text search engine
│   ├── crypto-service.js     # E2E encryption
│   ├── device-sync-service.js# Multi-device sync
│   └── admin-service.js      # Admin operations
├── routes/
│   ├── search.js             # Search endpoints
│   ├── crypto.js             # Encryption endpoints
│   ├── sync.js               # Sync endpoints
│   └── admin.js              # Admin endpoints
├── public/
│   ├── search.html           # Search UI
│   └── admin-dashboard.html  # Admin panel
├── tests/
│   ├── search.test.js        # Search tests
│   ├── crypto.test.js        # Crypto tests
│   └── sync.test.js          # Sync tests
├── migrations/               # Database migrations
└── docs/                     # Additional documentation
```

## 2. Features Summary

### Search (Full-text with Filters)
- **PostgreSQL FTS**: Leverages native full-text search with tsvector/tsquery
- **Rich Filters**: Sender, date range, conversation, read status
- **Saved Searches**: Store and reuse complex queries
- **Auto-complete**: Real-time search suggestions
- **Caching**: Redis-based result caching with 5-minute TTL

### Multi-device Sync
- **Delta Sync**: Only sync changes since last connection
- **Read Status**: Per-device tracking of message read state
- **Conflict Resolution**: Latest timestamp wins for concurrent edits
- **Offline Queue**: Changes stored and retried when reconnected
- **WebSocket**: Real-time push for instant updates

### E2E Encryption
- **AES-256-GCM**: Symmetric encryption for messages
- **RSA-4096**: Asymmetric encryption for key exchange
- **Digital Signatures**: Message authenticity verification
- **Key Rotation**: Version tracking with backward compatibility
- **Secure Storage**: Hardware security module integration ready

### Admin Dashboard
- **User Management**: Create, suspend, delete accounts
- **Analytics**: Real-time usage metrics and charts
- **Message Moderation**: Review and act on reported content
- **System Health**: Service status and performance metrics
- **Audit Logs**: Complete administrative action history

## 3. API Documentation

### Authentication
All endpoints require JWT Bearer token authentication:
```
Authorization: Bearer <jwt-token>
```

Rate limit: 1000 requests per minute per user

### Search Endpoints

#### POST /api/search
Search messages with filters.

**Request:**
```json
{
  "query": "hello world",
  "filters": {
    "sender": "john@example.com",
    "startDate": "2024-01-01",
    "endDate": "2024-01-31",
    "conversationId": 123,
    "unread": true
  },
  "limit": 20,
  "offset": 0
}
```

**Response:**
```json
{
  "results": [{
    "id": 1,
    "content": "Hello world message",
    "sender": "john@example.com",
    "created_at": "2024-01-15T10:00:00Z",
    "highlight": "<mark>Hello world</mark> message"
  }],
  "total": 42,
  "pagination": {
    "limit": 20,
    "offset": 0,
    "hasMore": true
  }
}
```

#### POST /api/search/saved
Create saved search.

**Request:**
```json
{
  "name": "Unread from John",
  "query": "important",
  "filters": {
    "sender": "john@example.com",
    "unread": true
  }
}
```

#### GET /api/search/saved
List saved searches.

#### GET /api/search/saved/:id/run
Execute saved search.

#### DELETE /api/search/saved/:id
Delete saved search.

#### GET /api/search/suggestions?q=hello
Get search suggestions.

#### POST /api/search/index/rebuild
Rebuild search index (admin only).

### Sync Endpoints

#### POST /api/sync/device
Register new device.

**Request:**
```json
{
  "deviceId": "unique-device-id",
  "deviceName": "iPhone 15 Pro",
  "platform": "ios",
  "pushToken": "fcm-token"
}
```

#### GET /api/sync/changes?deviceId=xxx&since=2024-01-01T00:00:00Z
Get changes since timestamp.

#### POST /api/sync/read
Mark messages as read.

**Request:**
```json
{
  "deviceId": "device-123",
  "messageIds": [1, 2, 3],
  "conversationId": 100
}
```

#### GET /api/sync/status?deviceId=xxx
Get device sync status.

#### DELETE /api/sync/device/:deviceId
Unregister device.

### Crypto Endpoints

#### GET /api/crypto/public-key
Get server's public key.

#### POST /api/crypto/key-exchange
Exchange encryption keys.

**Request:**
```json
{
  "publicKey": "-----BEGIN PUBLIC KEY-----..."
}
```

#### POST /api/crypto/encrypt
Encrypt message.

**Request:**
```json
{
  "conversationId": 123,
  "content": "Secret message"
}
```

#### POST /api/crypto/decrypt
Decrypt message.

#### POST /api/crypto/rotate-key
Rotate encryption keys.

### Admin Endpoints

#### GET /api/admin/users
List all users.

#### POST /api/admin/users
Create user account.

#### PUT /api/admin/users/:userId
Update user.

#### DELETE /api/admin/users/:userId
Delete user.

#### POST /api/admin/users/:userId/suspend
Suspend user account.

#### GET /api/admin/analytics
Get usage analytics.

#### GET /api/admin/analytics/live
Real-time metrics stream (SSE).

#### GET /api/admin/messages/reported
List reported messages.

#### POST /api/admin/messages/:messageId/moderate
Moderate message.

#### GET /api/admin/system/health
System health check.

#### GET /api/admin/audit-logs
Administrative action logs.

#### GET /api/admin/revenue
Revenue metrics.

## 4. Database Schema

### Core Tables

```sql
-- Users table
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  username VARCHAR(100) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  last_login TIMESTAMP,
  INDEX idx_users_email (email),
  INDEX idx_users_status (status)
);

-- Conversations table
CREATE TABLE conversations (
  id SERIAL PRIMARY KEY,
  type VARCHAR(20) NOT NULL, -- 'direct' or 'group'
  name VARCHAR(255),
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  INDEX idx_conversations_type (type)
);

-- Messages table with FTS
CREATE TABLE messages (
  id SERIAL PRIMARY KEY,
  conversation_id INT REFERENCES conversations(id),
  sender_id INT REFERENCES users(id),
  content TEXT,
  encrypted_content JSONB,
  key_version INT DEFAULT 1,
  created_at TIMESTAMP DEFAULT NOW(),
  edited_at TIMESTAMP,
  deleted_at TIMESTAMP,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  INDEX idx_messages_conversation (conversation_id),
  INDEX idx_messages_sender (sender_id),
  INDEX idx_messages_created (created_at DESC),
  INDEX idx_messages_search USING GIN (search_vector)
);

-- Device sync tables
CREATE TABLE devices (
  id SERIAL PRIMARY KEY,
  device_id VARCHAR(255) UNIQUE NOT NULL,
  user_id INT REFERENCES users(id),
  device_name VARCHAR(255),
  platform VARCHAR(50),
  push_token TEXT,
  last_sync TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  INDEX idx_devices_user (user_id)
);

CREATE TABLE device_read_status (
  device_id VARCHAR(255) REFERENCES devices(device_id),
  message_id INT REFERENCES messages(id),
  read_at TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (device_id, message_id),
  INDEX idx_read_status_device (device_id)
);

CREATE TABLE sync_changes (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  type VARCHAR(50),
  data JSONB,
  timestamp TIMESTAMP DEFAULT NOW(),
  INDEX idx_sync_changes_user_time (user_id, timestamp)
);

-- Encryption keys
CREATE TABLE encryption_keys (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  public_key TEXT,
  key_version INT DEFAULT 1,
  created_at TIMESTAMP DEFAULT NOW(),
  expires_at TIMESTAMP,
  INDEX idx_keys_user_version (user_id, key_version)
);

-- Admin tables
CREATE TABLE audit_logs (
  id SERIAL PRIMARY KEY,
  admin_id INT REFERENCES users(id),
  action VARCHAR(100),
  target_type VARCHAR(50),
  target_id INT,
  details JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  INDEX idx_audit_admin (admin_id),
  INDEX idx_audit_created (created_at DESC)
);
```

### ER Diagram (Text)

```
users (1) ────────────────── (∞) devices
  │                                │
  │                                │
  ├──── (∞) conversations         │
  │              │                 │
  │              │                 │
  │         (∞) messages ─────────┤
  │              │                 │
  │              │            device_read_status
  │              │
  │         search_vector
  │
  ├──── (∞) encryption_keys
  │
  └──── (∞) audit_logs
```

## 5. Deployment

### Prerequisites

- **Node.js**: 16.0 or higher
- **PostgreSQL**: 12.0 or higher
- **Redis**: 6.0 or higher
- **PM2**: For process management (optional)

### Environment Variables

Create `.env` file:

```bash
# Server
NODE_ENV=production
PORT=3000

# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/onigashima
DB_POOL_SIZE=20

# Redis
REDIS_URL=redis://localhost:6379
REDIS_PASSWORD=yourredispass

# JWT
JWT_SECRET=your-super-secret-jwt-key
JWT_EXPIRY=24h

# Encryption
ENCRYPTION_KEY=your-32-byte-base64-key

# Stripe (optional)
STRIPE_SECRET_KEY=sk_live_xxx
STRIPE_WEBHOOK_SECRET=whsec_xxx

# Email
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password

# Monitoring
SENTRY_DSN=https://xxx@sentry.io/xxx
NEW_RELIC_LICENSE_KEY=xxx
```

### Installation Steps

```bash
# 1. Clone repository
git clone https://github.com/yourusername/onigashima.git
cd onigashima

# 2. Install dependencies
npm install

# 3. Run database migrations
npm run migrate

# 4. Build assets (if any)
npm run build

# 5. Start server
npm run start

# Or with PM2
pm2 start ecosystem.config.js
```

### Database Migrations

```bash
# Run all pending migrations
npm run migrate

# Create new migration
npm run migrate:create -- create_new_table

# Rollback last migration
npm run migrate:rollback
```

## 6. Configuration

### Database Connection

Configure in `config/database.js`:

```javascript
module.exports = {
  production: {
    client: 'postgresql',
    connection: process.env.DATABASE_URL,
    pool: {
      min: 2,
      max: process.env.DB_POOL_SIZE || 10
    },
    migrations: {
      directory: './migrations'
    }
  }
};
```

### Redis Cache Settings

Configure in `config/cache.js`:

```javascript
module.exports = {
  redis: {
    url: process.env.REDIS_URL,
    password: process.env.REDIS_PASSWORD,
    ttl: {
      search: 300,      // 5 minutes
      user: 3600,       // 1 hour
      session: 86400    // 24 hours
    }
  }
};
```

### JWT Configuration

```javascript
module.exports = {
  secret: process.env.JWT_SECRET,
  expiresIn: process.env.JWT_EXPIRY || '24h',
  algorithm: 'HS256'
};
```

### Payment Configuration

```javascript
module.exports = {
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    plans: {
      basic: 'price_xxx',
      pro: 'price_yyy',
      enterprise: 'price_zzz'
    }
  }
};
```

## 7. Testing

### Running Tests

```bash
# Run all tests
npm test

# Run specific test file
npm test search.test.js

# Run with coverage
npm run coverage

# Run integration tests
npm run test:integration

# Watch mode
npm run test:watch
```

### Test Coverage Report

```bash
npm run coverage
```

Generates coverage report in `coverage/lcov-report/index.html`

Target coverage: 80%+ for all modules

### Integration Testing

```bash
# Start test database
docker-compose -f docker-compose.test.yml up -d

# Run integration tests
npm run test:integration

# Cleanup
docker-compose -f docker-compose.test.yml down
```

## 8. Performance

### PostgreSQL FTS Optimization

```sql
-- Create GIN index for search
CREATE INDEX idx_messages_fts ON messages USING GIN(search_vector);

-- Optimize queries with partial indexes
CREATE INDEX idx_messages_unread ON messages(conversation_id) 
WHERE deleted_at IS NULL AND is_read = false;

-- Vacuum and analyze regularly
VACUUM ANALYZE messages;
```

### Redis Caching Strategy

- **Search Results**: 5-minute TTL, key by query hash
- **User Sessions**: 24-hour TTL, refresh on activity
- **Device Sync State**: 1-hour TTL, invalidate on change
- **Public Keys**: 7-day TTL, rotate weekly

### WebSocket Connection Limits

```javascript
const wsServer = new WebSocket.Server({
  maxPayload: 10 * 1024 * 1024,  // 10MB
  perMessageDeflate: true,         // Compression
  clientTracking: true,
  maxConnections: 10000            // Per server
});
```

### Message Queue Batching

```javascript
// Batch sync updates
const batchProcessor = new BatchProcessor({
  batchSize: 100,
  flushInterval: 1000,  // 1 second
  processor: async (batch) => {
    await syncService.processBatch(batch);
  }
});
```

### Database Query Optimization

- Use prepared statements
- Implement connection pooling
- Add appropriate indexes
- Regular VACUUM ANALYZE
- Monitor slow query log

## 9. Security

### JWT Authentication

```javascript
// Middleware
app.use('/api', authenticate);

// Token validation
const payload = jwt.verify(token, config.jwt.secret);
```

### Rate Limiting

```javascript
const rateLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute
  max: 1000,            // requests
  message: 'Too many requests',
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api', rateLimiter);
```

### SQL Injection Prevention

- Use parameterized queries
- Input validation with Joi
- Escape special characters
- Whitelist allowed fields

### XSS Protection

```javascript
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"]
    }
  }
}));
```

### CORS Configuration

```javascript
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
  credentials: true,
  optionsSuccessStatus: 200
}));
```

### Encryption at Rest

- Database: Use PostgreSQL TDE
- Files: Encrypt with AES-256
- Backups: Encrypted snapshots

### Encryption in Transit

- Force HTTPS with HSTS
- TLS 1.2 minimum
- Strong cipher suites
- Certificate pinning for mobile

## 10. Monitoring

### Health Check Endpoint

```javascript
GET /api/health

Response:
{
  "status": "healthy",
  "uptime": 3600,
  "timestamp": "2024-01-15T10:00:00Z",
  "services": {
    "database": "connected",
    "redis": "connected",
    "websocket": "active"
  }
}
```

### Logging Strategy

```javascript
// Winston configuration
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.json(),
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error' }),
    new winston.transports.File({ filename: 'combined.log' })
  ]
});
```

### Error Tracking (Sentry)

```javascript
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV,
  integrations: [
    new Sentry.Integrations.Http({ tracing: true }),
    new Sentry.Integrations.Express({ app })
  ],
  tracesSampleRate: 0.1
});
```

### Performance Monitoring (New Relic)

```javascript
require('newrelic');

// Custom metrics
newrelic.recordMetric('Custom/SearchLatency', searchTime);
newrelic.recordMetric('Custom/EncryptionTime', encryptTime);
```

### Database Query Logging

```javascript
// Log slow queries
db.on('query', (query) => {
  if (query.duration > 100) {
    logger.warn('Slow query detected', {
      sql: query.sql,
      duration: query.duration,
      bindings: query.bindings
    });
  }
});
```

## 11. Troubleshooting

### Common Issues

#### High Memory Usage
- **Cause**: Memory leak in WebSocket connections
- **Solution**: Implement connection cleanup, set max payload size

#### Search Performance Degradation
- **Cause**: Missing indexes, large result sets
- **Solution**: Run VACUUM ANALYZE, add partial indexes

#### Sync Conflicts
- **Cause**: Clock skew between devices
- **Solution**: Use server timestamps, implement vector clocks

#### Encryption Failures
- **Cause**: Key version mismatch
- **Solution**: Check key rotation logs, ensure backward compatibility

### Debug Mode

```bash
# Enable debug logging
DEBUG=* npm run dev

# Specific module debug
DEBUG=search:*,sync:* npm run dev
```

### Log File Locations

- **Application logs**: `/var/log/onigashima/app.log`
- **Error logs**: `/var/log/onigashima/error.log`
- **Access logs**: `/var/log/onigashima/access.log`
- **Database logs**: `/var/log/postgresql/postgresql.log`

### Performance Profiling

```bash
# CPU profiling
node --prof index.js

# Memory snapshot
node --inspect index.js
# Chrome DevTools > Memory > Take snapshot
```

## 12. Contributing

### Code Style Guide

- **ESLint**: Airbnb configuration
- **Prettier**: Auto-formatting
- **Commits**: Conventional commits

```bash
# Lint code
npm run lint

# Format code
npm run format

# Pre-commit hook
npm run prepare
```

### Git Workflow

1. Fork repository
2. Create feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'feat: add amazing feature'`
4. Push branch: `git push origin feature/amazing-feature`
5. Open Pull Request

### Testing Requirements

- All new features must have tests
- Maintain 80%+ code coverage
- Include integration tests for APIs
- Document test scenarios

### PR Process

1. **Code Review**: Required from 2 maintainers
2. **CI Checks**: All tests must pass
3. **Coverage**: No decrease in coverage
4. **Documentation**: Update relevant docs
5. **Changelog**: Add entry for user-facing changes

### Release Process

```bash
# 1. Update version
npm version minor

# 2. Generate changelog
npm run changelog

# 3. Create release
git tag v1.2.0
git push --tags

# 4. Deploy
npm run deploy:production
```

---

## Conclusion

Onigashima Week 6 provides a robust, secure, and scalable messaging platform. This documentation covers all aspects from development to production deployment. For additional support, please refer to:

- **GitHub Issues**: Bug reports and feature requests
- **Discord**: Community support
- **Email**: support@onigashima.app

Last updated: March 2024