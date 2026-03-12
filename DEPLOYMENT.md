# Onigashima Deployment Guide

## Overview

This guide covers the complete infrastructure setup for Onigashima:
- **Backend API:** Node.js/Express on Heroku
- **Database:** PostgreSQL on AWS RDS
- **CI/CD:** GitHub Actions with automated testing & deployment
- **Monitoring:** CloudWatch alarms + Heroku logs

---

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                      GitHub Repository                      │
│  - Source code                                              │
│  - GitHub Actions (test & deploy on push)                  │
└────────────────────────┬────────────────────────────────────┘
                         │
                         │ (git push origin main)
                         │
        ┌────────────────┴─────────────────┐
        │                                  │
        ▼                                  ▼
   ┌─────────────┐              ┌──────────────────┐
   │   Heroku    │              │  AWS RDS         │
   │ Backend API │──────────────│  PostgreSQL      │
   │ Node/Expres │  (DATABASE_  │  - 20GB storage  │
   │ Port 3000   │   URL)       │  - Multi-AZ      │
   │             │              │  - Backups (30d) │
   └─────────────┘              │  - CloudWatch    │
        │                       └──────────────────┘
        │
        └─── WebSocket/REST API ───┐
                                    │
        ┌───────────────────────────┴──────────────┐
        │                                          │
        ▼                                          ▼
   ┌──────────────┐                        ┌──────────────┐
   │  iOS App     │                        │  macOS App   │
   │  (Momotaro)  │                        │  (Installer) │
   └──────────────┘                        └──────────────┘
```

---

## Prerequisites

- AWS Account (for RDS)
- Heroku Account (for backend hosting)
- GitHub Account (for source & CI/CD)
- Terraform installed locally (`terraform --version`)
- Heroku CLI installed (`heroku --version`)
- PostgreSQL client (for local testing)

---

## Phase 1: AWS Infrastructure Setup (Terraform)

### 1.1 Install Terraform

```bash
# macOS with Homebrew
brew install terraform

# Verify installation
terraform --version
```

### 1.2 Configure AWS Credentials

```bash
# Install AWS CLI
brew install awscli

# Configure credentials
aws configure
# Enter: AWS Access Key ID
#        AWS Secret Access Key
#        Default region: us-east-1
#        Output format: json
```

### 1.3 Initialize Terraform

```bash
# Navigate to project directory
cd onigashima/

# Initialize Terraform (downloads AWS provider)
terraform init
```

### 1.4 Create terraform.tfvars

Copy the example and update with your desired values:

```bash
cp terraform/terraform.tfvars.example terraform/terraform.tfvars

# Edit terraform.tfvars and set:
# - aws_region (default: us-east-1)
# - db_instance_class (default: db.t3.small for testing, db.t3.medium for prod)
# - allocated_storage (default: 20GB)
# - db_password (IMPORTANT: Use a strong password!)
```

### 1.5 Plan the Infrastructure

```bash
terraform plan -out=tfplan

# Review the output
# Should create:
# - VPC with 2 subnets
# - Security groups
# - RDS PostgreSQL instance
# - CloudWatch log group + alarms
```

### 1.6 Apply the Infrastructure

```bash
terraform apply tfplan

# Wait 5-10 minutes for RDS to be created
# Once complete, note the outputs:
# - rds_endpoint
# - database_connection_string (save this!)
# - vpc_id
# - security_group_id
```

### 1.7 Verify Database Connection

```bash
# Get the RDS endpoint from terraform output
RDS_HOST=$(terraform output -raw rds_address)

# Test connection (if PostgreSQL client is installed)
psql -h $RDS_HOST -U postgres -d onigashima

# Or use DBeaver, pgAdmin, or another client
```

---

## Phase 2: Heroku Deployment

### 2.1 Login to Heroku

```bash
heroku login
# Opens browser to authenticate
```

### 2.2 Create Heroku App

```bash
# Create app
heroku create onigashima

# Verify app created
heroku apps:list

# Note the app URL (e.g., https://onigashima-xxxxx.herokuapp.com)
```

### 2.3 Set Environment Variables

Get your RDS connection string from Terraform:

```bash
# Get database connection string
DATABASE_URL=$(terraform output -raw database_connection_string)

# Set Heroku config variables
heroku config:set -a onigashima \
  DATABASE_URL="$DATABASE_URL" \
  JWT_SECRET="your-super-secret-jwt-key" \
  NODE_ENV="production"

# Verify
heroku config -a onigashima
```

### 2.4 Deploy Manually (First Time)

```bash
# Add Heroku as a git remote
heroku git:remote -a onigashima

# Deploy
git push heroku main

# Watch logs
heroku logs --tail -a onigashima

# Once deployed, test the API
curl https://onigashima-xxxxx.herokuapp.com/health
```

---

## Phase 3: GitHub Actions CI/CD Setup

### 3.1 Add GitHub Secrets

Go to GitHub repo → Settings → Secrets and variables → Actions

Add these secrets:

```
HEROKU_API_KEY          → Get from: heroku auth:token
HEROKU_APP_NAME         → onigashima
HEROKU_EMAIL            → your-email@example.com
DB_HOST                 → (terraform output rds_address)
DB_PORT                 → 5432
DB_USER                 → postgres
DB_PASSWORD             → (your terraform db_password)
DB_NAME                 → onigashima
JWT_SECRET              → (same as Heroku config)
SLACK_WEBHOOK_URL       → (optional, for notifications)
```

### 3.2 Get Heroku API Token

```bash
heroku auth:token
# Copy the output (don't share this!)
```

### 3.3 GitHub Actions Workflow

The `.github/workflows/deploy.yml` file is already configured. It will:

1. **On every push to `main`:**
   - Run tests (`npm test`)
   - Run linter (`npm run lint`)

2. **If tests pass:**
   - Deploy to Heroku
   - Send Slack notification

### 3.4 Test the Workflow

```bash
# Make a change and push
echo "# Updated" >> README.md
git add README.md
git commit -m "Test deployment workflow"
git push origin main

# Watch GitHub Actions in the Actions tab
# Watch Heroku deployment: heroku logs --tail
```

---

## Phase 4: Monitoring & Alerting

### 4.1 CloudWatch Alarms (AWS)

Terraform automatically creates alarms for:
- **Database CPU > 80%** 
- **Database Connections > 80**

View in AWS Console:
```
CloudWatch → Alarms → onigashima-db-*
```

### 4.2 Heroku Logs

```bash
# Real-time logs
heroku logs --tail -a onigashima

# View specific dyno logs
heroku logs -d web -a onigashima

# Search logs
heroku logs --tail -a onigashima | grep ERROR
```

### 4.3 RDS Monitoring

```bash
# Via AWS Console:
# RDS → Databases → onigashima-postgres → Monitoring

# Or via AWS CLI:
aws rds describe-db-instances --db-instance-identifier onigashima-postgres
```

---

## Common Tasks

### Scale Heroku Dyno

```bash
# 1 web dyno
heroku ps:scale web=1 -a onigashima

# 2 web dynos (for high traffic)
heroku ps:scale web=2 -a onigashima

# View current dynos
heroku ps -a onigashima
```

### Update Database Password

```bash
# Generate new password
# Update terraform.tfvars with new db_password
# Re-apply:
terraform apply

# Update Heroku config
heroku config:set -a onigashima DATABASE_URL="new-connection-string"
```

### Rollback Deployment

```bash
# View recent releases
heroku releases -a onigashima

# Rollback to previous release
heroku releases:rollback v5 -a onigashima
```

### Connect to PostgreSQL Directly

```bash
# Via psql (if installed)
PGPASSWORD=your-db-password psql \
  -h $(terraform output -raw rds_address) \
  -U postgres \
  -d onigashima

# Run SQL
SELECT * FROM users;
```

### View Database Backups

```bash
# AWS Console:
# RDS → Databases → onigashima-postgres → Backups

# Latest backup created at:
aws rds describe-db-instances \
  --db-instance-identifier onigashima-postgres \
  --query 'DBInstances[0].LatestRestorableTime'
```

---

## Troubleshooting

### Deployment Fails

```bash
# Check Heroku logs
heroku logs --tail -a onigashima

# Check GitHub Actions logs
# GitHub → Actions → Latest workflow run

# Common issues:
# - Missing environment variables: heroku config
# - Database connection: heroku pg:info
# - Out of dynos: heroku ps
```

### Database Connection Timeout

```bash
# Check RDS status
aws rds describe-db-instances \
  --db-instance-identifier onigashima-postgres

# Check security groups allow port 5432
aws ec2 describe-security-groups \
  --query 'SecurityGroups[?GroupName==`onigashima-db-security-group`]'

# If needed, update security group:
aws ec2 authorize-security-group-ingress \
  --group-name onigashima-db-security-group \
  --protocol tcp \
  --port 5432 \
  --cidr 0.0.0.0/0
```

### High Database CPU

```bash
# Check slow queries
# Use RDS Performance Insights (AWS Console)

# Or scale up instance
# Edit terraform/terraform.tfvars:
# db_instance_class = "db.t3.medium"
# terraform apply
```

---

## Costs Estimate (Monthly)

| Service | Type | Cost |
|---------|------|------|
| Heroku | 1 Web Dyno (Standard-1X) | $50 |
| AWS RDS | db.t3.small, 20GB gp3 | $40-60 |
| AWS Data Transfer | Estimated (low) | $5-10 |
| **Total** | | **$95-120/mo** |

*Costs vary by region and usage. Use AWS/Heroku pricing calculators for exact estimates.*

---

## Next Steps

1. ✅ Set up AWS infrastructure (Terraform)
2. ✅ Deploy to Heroku
3. ✅ Configure GitHub Actions
4. ✅ Set up monitoring
5. **→ Deploy iOS app** (connects to Heroku backend)
6. **→ Deploy macOS installer** (manages local device config)
7. **→ Load testing & optimization**
8. **→ Production launch**

---

## Support

For issues or questions:
1. Check CloudWatch/Heroku logs
2. Review AWS RDS status
3. Check GitHub Actions workflow
4. Verify environment variables

---

**Last Updated:** March 12, 2026
**Status:** Infrastructure IaC ready for deployment
