import type { APIAIModulePortConfig } from "../python-api-ai-module.js";

/**
 * テスト用の設定
 */
export const testConfig: APIAIModulePortConfig = {
  // ダミーキー（実際のAPI呼び出しは行わない）
  azureOpenAIApiKey: "test-azure-key",
  azureOpenAIEndpoint: "https://test-endpoint.openai.azure.com/",
  azureOpenAIAPIVersion: "2023-05-15",
  azureOpenAIModelGPT4O: "gpt-4o",
  azureOpenAIModelGPT4OMini: "gpt-4o-mini",
  azureOpenAIModelGPT41: "gpt-4-turbo",
  
  awsBedrockRegion: "us-east-1",
  awsBedrockModelId: "anthropic.claude-3-sonnet",
  
  sessionS3Bucket: "test-session-bucket",
  internalApiUrlBase: "http://localhost:3001",
  s3EndpointUrl: "http://localhost:4566", // LocalStack
  
  // テストモード設定
  testMode: true,
  testPort: "18001", // 本番用(18000)と異なるポートを使用
};

/**
 * テスト用のユーザーデータ
 */
export const testUserData = {
  userId: "test-user-001",
  userName: "テストユーザー",
  userDepartment: "開発部",
};

/**
 * テスト用のドキュメントデータ
 */
export const testDocumentData = {
  documentId: "test-doc-001",
  outputJsonPath: "/tmp/test-document.json",
  imageBasePath: "/tmp/test-images",
};

/**
 * テスト用セッションID
 */
export const testSessionId = "test-session-001";