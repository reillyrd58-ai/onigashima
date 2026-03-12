output "rds_endpoint" {
  description = "RDS instance endpoint"
  value       = aws_db_instance.onigashima.endpoint
}

output "rds_address" {
  description = "RDS instance address (hostname only)"
  value       = aws_db_instance.onigashima.address
}

output "rds_port" {
  description = "RDS instance port"
  value       = aws_db_instance.onigashima.port
}

output "rds_database_name" {
  description = "Database name"
  value       = aws_db_instance.onigashima.db_name
}

output "database_connection_string" {
  description = "PostgreSQL connection string for application use"
  value       = "postgresql://${var.db_username}:${var.db_password}@${aws_db_instance.onigashima.address}:${aws_db_instance.onigashima.port}/${aws_db_instance.onigashima.db_name}"
  sensitive   = true
}

output "vpc_id" {
  description = "VPC ID"
  value       = aws_vpc.onigashima.id
}

output "db_subnet_group_name" {
  description = "DB subnet group name"
  value       = aws_db_subnet_group.onigashima.name
}

output "security_group_id" {
  description = "RDS security group ID"
  value       = aws_security_group.onigashima_db.id
}

output "cloudwatch_log_group" {
  description = "CloudWatch log group for RDS"
  value       = aws_cloudwatch_log_group.onigashima_db_logs.name
}
