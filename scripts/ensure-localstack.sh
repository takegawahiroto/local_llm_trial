#!/bin/bash

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# LocalStack DynamoDB setup script
set -e

# DynamoDB Localの起動確認とセットアップ
if ! curl -s http://localhost:4566/_localstack/health > /dev/null 2>&1; then
  echo "⚠️  Starting LocalStack DynamoDB..."
  docker compose -f $dir/docker-compose.localstack.yml up -d localstack
fi


# Wait for LocalStack to be ready
echo "⏳ Waiting for LocalStack to be ready..."
until curl -f http://localhost:4566/_localstack/health > /dev/null 2>&1; do
  echo "Waiting for LocalStack..."
  sleep 1
done
echo "✅ LocalStack is ready"

