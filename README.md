# 🍑 Onigashima - Real-Time Messenger with Backup System

**Status:** ✅ **Week 4 Complete — LIVE IN PRODUCTION** (March 12, 2026)

## 🚀 Live Backend

**Production URL:** https://onigashima-70c03bd9f528.herokuapp.com/

**Health Check:**
```bash
curl https://onigashima-70c03bd9f528.herokuapp.com/health
# Response: {"status":"ok"}
```

**Infrastructure:**
- **Backend:** Heroku (Node.js/Express, v4 dyno)
- **Database:** AWS RDS PostgreSQL 17.6 (onigashima-postgres.cpfkdc948cgc.us-east-1.rds.amazonaws.com)
- **Storage:** 20GB, Multi-AZ, 30-day backups, encryption enabled
- **WebSocket:** Ready for real-time messaging
- **Deployed:** March 12, 2026 @ 5:44 PM EDT

## Deployment

### Quick Start (After Cloning)

```bash
# 1. Set environment variables
export DB_HOST=onigashima-postgres.cpfkdc948cgc.us-east-1.rds.amazonaws.com
export DB_PORT=5432
export DB_USER=postgres
export DB_PASSWORD=OnigashimaDB2026!Secure
export DB_NAME=onigashima
export JWT_SECRET=<your-jwt-secret>
export NODE_ENV=production

# 2. Install & run
npm install
npm start

# 3. Backend runs on http://localhost:3000
```

### Production (Heroku)

**Already Deployed:** https://onigashima-70c03bd9f528.herokuapp.com/

**To redeploy:**
```bash
export HEROKU_API_KEY=<your-heroku-api-key>
heroku git:remote -a onigashima
git push heroku main
```

**Config variables (already set):**
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` (AWS RDS)
- `JWT_SECRET` (for auth tokens)
- `NODE_ENV=production`

### Database (AWS RDS)

**Connection string:**
```
postgresql://postgres:OnigashimaDB2026!Secure@onigashima-postgres.cpfkdc948cgc.us-east-1.rds.amazonaws.com:5432/onigashima
```

**Specs:**
- Engine: PostgreSQL 17.6
- Instance: db.t3.small (1GB RAM, 20GB storage)
- Multi-AZ: Enabled (automatic failover)
- Backups: 30-day retention
- Encryption: Enabled (at-rest)
- Logs: CloudWatch (7-day retention)

---

## Overview

Onigashima is a **real-time cross-platform messenger** (macOS + iPhone) with **encrypted backup system**. Built with:
- **Backend:** Node.js/Express, PostgreSQL, WebSocket
- **macOS:** SwiftUI, Core Data, WebSocket client
- **iPhone:** SwiftUI, Core Data, WebSocket client
- **Week 5:** Complete backup system (encryption, auto-scheduling, restore)

## Architecture

```
Backend (Node.js/Express)
  ├── WebSocket Server (real-time messaging)
  ├── REST API (users, devices, pairing)
  ├── Backup System (AES-256-GCM encryption, gzip compression)
  └── PostgreSQL Database

macOS Client (SwiftUI)
  ├── Chat UI (messages, real-time sync)
  ├── Device Pairing (QR code)
  ├── Backup Management (list, restore, settings)
  └── Core Data (local persistence)

iOS Client (SwiftUI)
  ├── Chat UI (messages, real-time sync)
  ├── Device Pairing (QR code)
  ├── Backup Management (list, restore, settings)
  └── Core Data (local persistence)
```

## Features

### ✅ Core Messaging (Weeks 1-4)
- Real-time WebSocket communication
- Device pairing via QR code
- Message history + Core Data persistence
- Auto-reconnect on disconnect
- Keyboard shortcuts (macOS)

### ✅ Backup System (Week 5)
- **Automated 24-hour backups** with configurable schedule
- **AES-256-GCM encryption** (NIST standard)
- **gzip compression** (typical 60-70% ratio)
- **30-day retention policy** with auto-cleanup
- **Manual backup trigger** from UI
- **Restore verification** (integrity checks)
- **Soft deletes** (recovery possible)
- macOS + iOS backup management UI

## Installation

### Backend Setup

```bash
cd onigashima
npm install

# Configure environment
cp .env.example .env
# Edit .env with:
# - DATABASE_URL: PostgreSQL connection
# - JWT_SECRET: For authentication
# - BACKUP_ENCRYPTION_KEY: 32-byte hex string for AES-256-GCM
# - BACKUP_RETENTION_DAYS: 30 (default)

# Start server
npm start
```

### macOS Setup

1. Open `onigashima.xcodeproj` in Xcode
2. Select "macOS" scheme
3. Build and run (⌘+R)

### iOS Setup

1. Open `onigashima.xcodeproj` in Xcode
2. Select "iOS" scheme
3. Build and run (⌘+R) on iPhone simulator or device

## Week 5 Deliverables

### Backend (4 files, 1,404 lines)
- **backup-service.js** (466 lines) — Core backup engine
- **routes/backups.js** (263 lines) — REST API (6 endpoints)
- **database-backup-schema.js** (319 lines) — PostgreSQL schema
- **backup-scheduler.js** (356 lines) — Auto-backup scheduler

### macOS UI (4 files, 1,859 lines)
- **BackupListView.swift** (482 lines) — List with pagination
- **BackupDetailView.swift** (502 lines) — Details + restore
- **BackupSettingsView.swift** (570 lines) — Settings + stats
- **BackupViewModel.swift** (305 lines) — State management

### iOS UI (4 files, 1,284 lines)
- **BackupListView.swift** (257 lines) — Mobile list
- **BackupDetailView.swift** (376 lines) — Details + restore
- **BackupSettingsView.swift** (383 lines) — Settings + gauge
- **BackupViewModel.swift** (268 lines) — State management

### Tests + Docs (4 files, 1,621 lines)
- **backup-service.test.js** (418 lines) — Unit tests
- **backup-routes.test.js** (499 lines) — API tests
- **BackupViewModel.test.swift** (368 lines) — Integration tests
- **WEEK_5_BACKUP_SYSTEM.md** (336 lines) — Documentation

**Total: 16 files, 6,168 lines of production-ready code**

## API Reference

### Backup Endpoints

**POST /backups** — Create manual backup
```bash
curl -X POST http://localhost:3000/backups \
  -H "Content-Type: application/json" \
  -d '{"deviceId": "uuid", "includeMessages": true}'
```

**GET /backups/:deviceId** — List backups
```bash
curl http://localhost:3000/backups/device-uuid?limit=20&offset=0
```

**GET /backups/:deviceId/:backupId** — Get backup details
```bash
curl http://localhost:3000/backups/device-uuid/backup-uuid
```

**POST /backups/:deviceId/:backupId/restore** — Restore backup
```bash
curl -X POST http://localhost:3000/backups/device-uuid/backup-uuid/restore \
  -H "Content-Type: application/json" \
  -d '{"overwrite": true}'
```

**DELETE /backups/:deviceId/:backupId** — Delete backup
```bash
curl -X DELETE http://localhost:3000/backups/device-uuid/backup-uuid
```

**GET /backups/:deviceId/status** — Get backup status
```bash
curl http://localhost:3000/backups/device-uuid/status
```

## Configuration

### Environment Variables

```bash
# Server
PORT=3000
NODE_ENV=production

# Database
DATABASE_URL=postgresql://user:password@localhost/onigashima

# Authentication
JWT_SECRET=your-secret-key-here

# Backups
BACKUP_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef  # 32 bytes (hex)
BACKUP_RETENTION_DAYS=30
BACKUP_SCHEDULE=0 2 * * *  # 2 AM daily (cron format)

# WebSocket
WS_HEARTBEAT_INTERVAL=30000  # 30 seconds
WS_RECONNECT_DELAY=5000      # 5 seconds
```

## Testing

### Backend Tests
```bash
npm test
# Runs Jest for backup-service.test.js and backup-routes.test.js
```

### Swift Tests
```bash
xcode test  # Or ⌘+U in Xcode
# Runs BackupViewModel.test.swift
```

## Performance

- **Backup Creation:** ~2-5 seconds (typical)
- **Restore Time:** <5 seconds (typical)
- **Compression Ratio:** 60-70% (typical)
- **Encryption:** AES-256-GCM (256-bit key, NIST standard)
- **Storage:** ~3-5 backups per device (30-day retention)

## Troubleshooting

### "Backup failed: ENOENT"
Check that `BACKUP_ENCRYPTION_KEY` environment variable is set:
```bash
export BACKUP_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef
```

### "Restore failed: Backup corrupted"
Run backup verification before restore:
```bash
curl http://localhost:3000/backups/device-uuid/backup-uuid/verify
```

### "Low storage warning"
Reduce retention period:
```bash
export BACKUP_RETENTION_DAYS=7  # Down from 30
```

### "WebSocket connection timeout"
Increase reconnect delay:
```bash
// In BackupViewModel.swift
let reconnectDelay: UInt64 = 10_000  // 10 seconds
```

## Week 6 Roadmap

- Advanced search + filtering
- Backup scheduling customization
- Multi-device sync
- End-to-end encryption for messages
- Admin dashboard
- Analytics + monitoring

## Development

### Running Locally

```bash
# Terminal 1: Backend
cd onigashima
npm start

# Terminal 2: macOS Client
open onigashima.xcodeproj
# Select macOS scheme, hit ⌘+R

# Terminal 3: iOS Client (in same Xcode window)
# Select iOS scheme, hit ⌘+R
```

### Build Stats

| Component | Files | Lines | Type |
|-----------|-------|-------|------|
| Backend | 4 | 1,404 | Node.js |
| macOS UI | 4 | 1,859 | SwiftUI |
| iOS UI | 4 | 1,284 | SwiftUI |
| Tests | 3 | 1,285 | Jest + XCTest |
| Docs | 1 | 336 | Markdown |
| **Total** | **16** | **6,168** | **Production** |

## License

MIT

## Support

For issues, see `WEEK_5_BACKUP_SYSTEM.md` troubleshooting section or contact maintainer.

---

**Built with 🍑 by Momotaro**  
Last updated: March 12, 2026
