import { resolve } from "node:path";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import type { z } from "zod";

import { coreConfigSchema } from "./deps.js";

export const loadConfigFromSSM = async (options: { endpoint?: string; parameterName: string }) => {
  const ssmClient = new SSMClient({ endpoint: options.endpoint });
  const command = new GetParameterCommand({
    Name: options.parameterName,
    WithDecryption: true,
  });
  const response = await ssmClient.send(command);
  if (!response.Parameter?.Value) {
    throw new Error(`Parameter ${options.parameterName} not found or empty`);
  }
  return coreConfigSchema.parse(JSON.parse(response.Parameter?.Value));
};

export const onAwsConfig = async () => {
  const config = await loadConfigFromSSM({
    parameterName: process.env.CORE_CONFIG_PARAMETER_NAME || "/repo/core/config",
  });
  return coreConfigSchema.parse(config);
};

export const localEnvConfig = async (options: { azureOpenAiApiKey: string }) => {
  const config = coreConfigSchema.parse({
    s3EndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    dynamoDBEndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    internalApiBaseUrl: "http://localhost:3000",
    aiModule: { type: "api", baseUrl: "http://localhost:8000" },
    documentAnalysisQueue: {
      type: "local",
      cwd: resolve(import.meta.dirname, "../../../python/document-parser/"),
      bedrockRegion: "us-east-1",
      bedrockModelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
    },
    documentStorage: { type: "s3", bucketName: "toyota-kt-dev", prefix: "documents/" },
    textCorrection: {
      type: "azure-openai",
      azureOpenAIApiVersion: "2024-10-21",
      azureOpenAIModel: "gpt-4.1-2025-04-14",
      azureOpenAIApiKey: options.azureOpenAiApiKey,
      azureOpenAIEndpoint: "https://oai-dev-toyota-kt-japan-east-sys.openai.azure.com/",
      cacheBucketName: "toyota-kt-dev",
    },
    dynamoDBTableNames: {
      document: "dev-document",
      chatSession: "dev-chat-session",
      chatMessage: "dev-chat-message",
      user: "dev-user",
      basicAuthInfo: "dev-basic-auth-info",
    },
    documentMetadataExtractor: {
      type: "pdfjs",
    },
  } satisfies z.input<typeof coreConfigSchema>);
  return config;
};

export const testConfig = async () => {
  const randomTableNames = {
    document: `test-document-${Math.random().toString(36).substring(2, 15)}`,
    chatSession: `test-chat-session-${Math.random().toString(36).substring(2, 15)}`,
    chatMessage: `test-chat-message-${Math.random().toString(36).substring(2, 15)}`,
    user: `test-user-${Math.random().toString(36).substring(2, 15)}`,
    basicAuthInfo: `test-basic-auth-info-${Math.random().toString(36).substring(2, 15)}`,
  };

  const config = coreConfigSchema.parse({
    s3EndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    dynamoDBEndpointUrl: `http://${process.env.LOCALSTACK_HOST}`,
    internalApiBaseUrl: "http://localhost:3000",
    aiModule: { type: "mock" },
    documentAnalysisQueue: { type: "mock" },
    documentStorage: { type: "s3", bucketName: "toyota-kt-dev", prefix: "documents/" },
    textCorrection: { type: "mock" },
    dynamoDBTableNames: randomTableNames,
    documentMetadataExtractor: { type: "pdfjs" },
  } satisfies z.input<typeof coreConfigSchema>);

  return config;
};
