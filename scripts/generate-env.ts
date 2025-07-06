import { z } from "zod";
import { configSchema as pythonApiConfigSchema } from "../apps/python-api/config-schema";
import { configSchema as documentParserConfigSchema } from "../apps/document-parser/config-schema";
import { apiConfigSchema } from "../apps/api/src/config";

import { EnvGenConfig, zodToEnvfile } from "../packages/shared/src/config/config-generator";

import { join } from "node:path";

const urlsSchema = z.object({
  localstackAwsEndpoint: z.string().url(),
  internalApiBaseUrl: z.string().url(),
  pythonApiBaseUrl: z.string().url(),
});

const localhostUrls = urlsSchema.parse({
  localstackAwsEndpoint: "http://localhost:4566",
  internalApiBaseUrl: "http://localhost:3000",
  pythonApiBaseUrl: "http://localhost:8000",
});

const dockerComposeUrls = urlsSchema.parse({
  localstackAwsEndpoint: "http://localstack:4566",
  internalApiBaseUrl: "http://api:3000",
  pythonApiBaseUrl: "http://python-api:8000",
});

const createEnvs = ({
  localstackAwsEndpoint,
  internalApiBaseUrl,
  pythonApiBaseUrl,
}: z.infer<typeof urlsSchema>) => {

  const pythonApiConfig = pythonApiConfigSchema.parse({
    awsBedrock: {
      region: "us-east-1",
      modelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
    },
    azureOpenai: {
      apiKey: process.env.AZURE_OPENAI_API_KEY || "",
      apiVersion: "2024-10-21",
      endpoint: "https://oai-dev-toyota-kt-japan-east-002.openai.azure.com/",
      modelGpt4o: "gpt-4o-2024-11-20",
      modelGpt4oMini: "gpt-4o-mini-2024-07-18",
      modelGpt41: "gpt-4.1-2025-04-14",
    },
    internalApiBaseUrl: internalApiBaseUrl,
    sessionS3Bucket: "toyota-kt-dev",
    s3EndpointUrl: localstackAwsEndpoint,
  } satisfies z.input<typeof pythonApiConfigSchema>);

  const documentParserConfig = documentParserConfigSchema.parse({
    awsBedrock: {
      region: "us-east-1",
      modelIdSonnet: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
    },
    internalApiBaseUrl: internalApiBaseUrl,
    s3EndpointUrl: localstackAwsEndpoint,
  } satisfies z.input<typeof documentParserConfigSchema>);

  const apiConfig = apiConfigSchema.parse({
    s3EndpointUrl: localstackAwsEndpoint,
    internalApiBaseUrl: internalApiBaseUrl,
    aiModule: {
      baseUrl: pythonApiBaseUrl,
    },
    documentAnalysisQueue: {
      jobDefinition: "document-analysis-job-definition",
      jobQueue: "document-analysis-job-queue",
      bedrockModelId: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
      bedrockRegion: "us-east-1",
    },
    documentStorage: { bucketName: "toyota-kt-dev", prefix: "documents/" },
    textCorrection: {
      type: "azure-openai",
      azureOpenAIApiVersion: "2024-10-21",
      azureOpenAIModel: "gpt-4.1-2025-04-14",
      azureOpenAIApiKey: process.env.AZURE_OPENAI_API_KEY || "",
      azureOpenAIEndpoint: "https://oai-dev-toyota-kt-japan-east-002.openai.azure.com/",
      cacheBucketName: "toyota-kt-dev",
    },
    basicAuthTableName: "dev-basic-auth-info",
    dynamoDBEndpointUrl: localstackAwsEndpoint,
    dynamoDBTableNames: {
      chatSession: "dev-chat_session",
      chatMessage: "dev-chat_message",
      document: "dev-document",
      user: "dev-user",
    },
    azureSpeechApiKey: process.env.AZURE_SPEECH_API_KEY || "",
    port: 3000,
  } satisfies z.input<typeof apiConfigSchema>);

  const localDevEnv = {
    nodeEnv: "development",
    logFormat: "dev",
  }
  return [
    { format: "python", data: pythonApiConfig },
    { format: "python", data: documentParserConfig },
    { format: "nodejs", data: apiConfig, varName: "API_CONFIG" },
    { format: "python", data: localDevEnv },
  ] as EnvGenConfig[];
}

export const generate = () => {
  const outPath = (file: string) => join(import.meta.dirname, "..", file);
  zodToEnvfile(createEnvs(localhostUrls), { outputPath: outPath(".env.gen") });
  zodToEnvfile(createEnvs(dockerComposeUrls), { outputPath: outPath(".env.docker.gen") });
}

if ((import.meta as unknown as { main: boolean }).main) {
  generate();
}
