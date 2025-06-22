#!/bin/bash

# LocalStack DynamoDB setup script
set -e

# DynamoDB Localの起動確認とセットアップ
if ! curl -s http://localhost:4566/_localstack/health > /dev/null 2>&1; then
  echo "⚠️  Starting LocalStack DynamoDB..."
  docker compose -f docker-compose.test.yml up -d localstack
fi


# Wait for LocalStack to be ready
echo "⏳ Waiting for LocalStack to be ready..."
until curl -f http://localhost:4566/_localstack/health > /dev/null 2>&1; do
  echo "Waiting for LocalStack..."
  sleep 1
done
echo "✅ LocalStack is ready"


# AWS CLI configuration for LocalStack
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_DEFAULT_REGION=us-east-1
export AWS_ENDPOINT_URL=http://localhost:4566

# Function to create table
create_table() {
  echo "Setting up DynamoDB tables for testing..."
  local table_name=$1
  local pk_name=$2
  local sk_name=$3
  
  echo "Creating table: $table_name"
  
  # Check if table already exists
  if aws dynamodb describe-table \
      --table-name "$table_name" \
      --endpoint-url "$AWS_ENDPOINT_URL" \
      --region "$AWS_DEFAULT_REGION" \
      > /dev/null 2>&1; then
    echo "⚠️  Table $table_name already exists, skipping creation"
    return 0
  fi
  
  aws dynamodb create-table \
    --table-name "$table_name" \
    --key-schema \
      "AttributeName=$pk_name,KeyType=HASH" \
      "AttributeName=$sk_name,KeyType=RANGE" \
    --attribute-definitions \
      "AttributeName=$pk_name,AttributeType=S" \
      "AttributeName=$sk_name,AttributeType=S" \
    --billing-mode PAY_PER_REQUEST \
    --endpoint-url "$AWS_ENDPOINT_URL" \
    --region "$AWS_DEFAULT_REGION"
    
  echo "✅ Table $table_name created successfully"
}

# Create Users table
# PK: userId, SK: userId
create_table "users" "userId" "SK"

# Create Documents table  
# PK: ownerId, SK: uploadedAt#id
create_table "documents" "ownerId" "SK"

# Create Chat Sessions table
# PK: userId, SK: lastUpdatedAt#documentId#id
create_table "chat-sessions" "userId" "SK"

# Create Chat Messages table
# PK: sessionId, SK: createdAt#id
create_table "chat-messages" "sessionId" "SK"

echo "🎉 All DynamoDB tables created successfully!"

# List tables to verify
echo "📋 Listing created tables:"
aws dynamodb list-tables --endpoint-url "$AWS_ENDPOINT_URL" --region "$AWS_DEFAULT_REGION"

echo "✨ DynamoDB setup complete!"
