terraform {
  required_version = ">= 1.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# Create VPC for RDS
resource "aws_vpc" "onigashima" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "onigashima-vpc"
  }
}

# Create subnets for RDS
resource "aws_subnet" "onigashima_1" {
  vpc_id                  = aws_vpc.onigashima.id
  cidr_block              = var.subnet_1_cidr
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = true

  tags = {
    Name = "onigashima-subnet-1"
  }
}

resource "aws_subnet" "onigashima_2" {
  vpc_id                  = aws_vpc.onigashima.id
  cidr_block              = var.subnet_2_cidr
  availability_zone       = data.aws_availability_zones.available.names[1]
  map_public_ip_on_launch = true

  tags = {
    Name = "onigashima-subnet-2"
  }
}

# Get available AZs
data "aws_availability_zones" "available" {
  state = "available"
}

# Create DB Subnet Group
resource "aws_db_subnet_group" "onigashima" {
  name       = "onigashima-db-subnet-group"
  subnet_ids = [aws_subnet.onigashima_1.id, aws_subnet.onigashima_2.id]

  tags = {
    Name = "onigashima-db-subnet-group"
  }
}

# Security Group for RDS
resource "aws_security_group" "onigashima_db" {
  name        = "onigashima-db-security-group"
  description = "Security group for Onigashima RDS"
  vpc_id      = aws_vpc.onigashima.id

  ingress {
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"] # In production, restrict to Heroku IP ranges

    description = "PostgreSQL from anywhere"
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "onigashima-db-security-group"
  }
}

# RDS PostgreSQL Instance
resource "aws_db_instance" "onigashima" {
  identifier     = var.db_identifier
  engine         = "postgres"
  engine_version = var.postgres_version
  instance_class = var.db_instance_class

  allocated_storage     = var.allocated_storage
  storage_type          = "gp3"
  storage_encrypted     = true
  iops                  = 3000
  

  db_name  = var.db_name
  username = var.db_username
  password = var.db_password

  db_subnet_group_name   = aws_db_subnet_group.onigashima.name
  vpc_security_group_ids = [aws_security_group.onigashima_db.id]

  multi_az               = var.multi_az
  publicly_accessible    = true
  skip_final_snapshot    = false
  final_snapshot_identifier = "onigashima-final-snapshot-${formatdate("YYYY-MM-DD-hhmm", timestamp())}"

  backup_retention_period = 30
  backup_window           = "03:00-04:00"
  maintenance_window      = "mon:04:00-mon:05:00"
  copy_tags_to_snapshot   = true

  enable_cloudwatch_logs_exports = ["postgresql"]
  enable_iam_database_authentication = true

  tags = {
    Name = "onigashima-db"
  }

  depends_on = [aws_security_group.onigashima_db]
}

# CloudWatch Log Group for RDS
resource "aws_cloudwatch_log_group" "onigashima_db_logs" {
  name              = "/aws/rds/onigashima"
  retention_in_days = 7

  tags = {
    Name = "onigashima-db-logs"
  }
}

# CloudWatch Alarm for Database CPU
resource "aws_cloudwatch_metric_alarm" "onigashima_db_cpu" {
  alarm_name          = "onigashima-db-high-cpu"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "CPUUtilization"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "Alert when database CPU exceeds 80%"

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.onigashima.id
  }
}

# CloudWatch Alarm for Database Connections
resource "aws_cloudwatch_metric_alarm" "onigashima_db_connections" {
  alarm_name          = "onigashima-db-high-connections"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "DatabaseConnections"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "Alert when database connections exceed 80"

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.onigashima.id
  }
}
