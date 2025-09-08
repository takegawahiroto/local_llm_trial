#!/bin/bash

# Claude Code GitHub Actions ロール作成スクリプト
# ==============================================
#
# このスクリプトは、GitHub Actions経由でAWS BedrockのClaude Codeを使用するために
# 必要なAWS IAMロールとOIDCプロバイダーを自動作成します。
#
# 機能:
# - gitリモートからGitHubリポジトリ情報を自動検出
# - GitHub Actions OIDCプロバイダーが存在しない場合は作成
# - リポジトリ用の適切な信頼ポリシーでIAMロールを作成
# - Claudeモデルアクセス用のBedrock権限を追加
# - ワークフローファイル内のロールARNを正しいアカウント番号で自動更新
#
# 前提条件:
# - 適切な権限でAWS CLIが設定済み
# - GitHubリモートを持つgitリポジトリ内で実行
# - ロール、ポリシー、OIDCプロバイダーを作成するIAM権限
#
# 使用方法:
#   $ awsume <profile>
#   $ ./scripts/create-claudecode-action-role.sh
#
# スクリプトの動作:
# 1. gitリモートからGitHubリポジトリ(org/repo)を検出
# 2. AWSアカウントIDを自動取得
# 3. 必要なIAMリソースを作成
# 4. .github/ファイル内のMARKERコメントを検索(テンプレートにはマーカーがすでに含まれています)
# 5. ロールARNを作成したアカウント番号で更新
#
# __CRELATE_CLAUDE_CODE_ROLE_MARKER__ コメント付きファイルは
# 正しいロールARNで自動更新されます。

set -e

# Auto-detect repository information using git
REMOTE_URL=$(git config --get remote.origin.url 2>/dev/null || echo "")

if [[ -z "$REMOTE_URL" ]]; then
    echo "Error: Not in a git repository or no remote origin found"
    exit 1
fi

# Extract org and repo from git remote URL
if [[ "$REMOTE_URL" =~ git@github\.com:(.+)/(.+)\.git$ ]] || [[ "$REMOTE_URL" =~ https://github\.com/(.+)/(.+)\.git$ ]] || [[ "$REMOTE_URL" =~ https://github\.com/(.+)/(.+)$ ]]; then
    ORG="${BASH_REMATCH[1]}"
    REPO="${BASH_REMATCH[2]}"
else
    echo "Error: Could not parse GitHub repository from remote URL: $REMOTE_URL"
    exit 1
fi

# Get AWS account ID
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text 2>/dev/null || echo "")

if [[ -z "$AWS_ACCOUNT_ID" ]]; then
    echo "Error: Unable to get AWS account ID. Please ensure AWS CLI is configured."
    exit 1
fi

# Check if OIDC provider exists
OIDC_PROVIDER_ARN="arn:aws:iam::${AWS_ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
if ! aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_PROVIDER_ARN" >/dev/null 2>&1; then
    echo "GitHub Actions OIDC provider not found. Will create it."
    NEEDS_OIDC_PROVIDER=true
else
    NEEDS_OIDC_PROVIDER=false
fi

# Display configuration and confirm
echo "Repository: $ORG/$REPO"
echo "AWS Account: $AWS_ACCOUNT_ID"
echo "Role Name: github-actions-claude-code"
if [[ "$NEEDS_OIDC_PROVIDER" == "true" ]]; then
    echo "Will create: GitHub Actions OIDC provider"
fi
echo

read -p "Proceed with creation? (y/N): " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Cancelled."
    exit 0
fi

# Create trust policy
TRUST_POLICY=$(cat <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Principal": {
        "Federated": "arn:aws:iam::${AWS_ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
      },
      "Condition": {
        "StringLike": {
          "token.actions.githubusercontent.com:sub": "repo:${ORG}/${REPO}:*"
        }
      }
    }
  ]
}
EOF
)

# Create bedrock policy
BEDROCK_POLICY=$(cat <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": [
        "arn:aws:bedrock:*::foundation-model/*",
        "arn:aws:bedrock:*:*:inference-profile/*"
      ]
    }
  ]
}
EOF
)

# Create OIDC provider if needed
if [[ "$NEEDS_OIDC_PROVIDER" == "true" ]]; then
    echo "Creating GitHub Actions OIDC provider..."
    # Modern AWS doesn't require thumbprint - it uses trusted CA list
    aws iam create-open-id-connect-provider \
        --url https://token.actions.githubusercontent.com \
        --client-id-list sts.amazonaws.com
fi

# if role already exists, skip creation

role_exists=$(aws iam get-role --role-name "github-actions-claude-code" >/dev/null 2>&1 && echo "true" || echo "false")

if [[ "$role_exists" == "true" ]]; then
    echo "Role github-actions-claude-code already exists. Skipping creation."
    echo
else
    # Create the IAM role
    echo "Creating IAM role..."
    aws iam create-role \
        --role-name "github-actions-claude-code" \
        --assume-role-policy-document "$TRUST_POLICY" \
        --description "Role for GitHub Actions to use Claude Code via AWS Bedrock" \
        || echo "Role already exists, proceeding to attach policy."
    
    # Add inline policy
    aws iam put-role-policy \
        --role-name "github-actions-claude-code" \
        --policy-name "bedrockPolicy" \
        --policy-document "$BEDROCK_POLICY" \
    echo "✓ Role created: $ROLE_ARN"
fi

# Output role ARN
ROLE_ARN=$(aws iam get-role --role-name "github-actions-claude-code" --query 'Role.Arn' --output text)

# Function to update role ARN in workflow files
update_role_arn_in_files() {
    local role_arn="$1"
    local updated_files=()
    
    echo "Searching for MARKER files in .github/workflows and .github/actions..."
    
    # Search for files containing MARKER in .github directories
    while IFS= read -r -d '' file; do
        if grep -q "__CRELATE_CLAUDE_CODE_ROLE_MARKER__" "$file" 2>/dev/null; then
            echo "Found MARKER in: $file"
            
            # Create backup
            cp "$file" "$file.backup"
            
            # Replace the role ARN
            if sed -i "s|arn:aws:iam::[0-9]*:role/github-actions-claude-code|$role_arn|g" "$file"; then
                updated_files+=("$file")
                echo "  ✓ Updated role ARN in $file"
            else
                echo "  ✗ Failed to update $file"
                # Restore from backup on failure
                mv "$file.backup" "$file"
            fi
        fi
    done < <(find .github \( -name "*.yml" -o -name "*.yaml" \) -print0 2>/dev/null)
    
    # Display updated files
    if [ ${#updated_files[@]} -gt 0 ]; then
        echo
        echo "Updated files:"
        for file in "${updated_files[@]}"; do
            echo "  - $file"
        done
        
        # Clean up backup files for successfully updated files
        for file in "${updated_files[@]}"; do
            rm -f "$file.backup"
        done
    else
        echo "No files were updated."
    fi
}

# Update role ARN in workflow files
update_role_arn_in_files "$ROLE_ARN"
