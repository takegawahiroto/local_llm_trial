import { refEnv } from "@repo/shared";
import { z } from "zod";

export const configSchema = z.object({
  azureOpenai: z.object({
    apiKey: refEnv("AZURE_OPENAI_API_KEY"),
    apiVersion: z.string().min(1),
    endpoint: z.string().url(),
    modelGpt4o: z.string().min(1),
    modelGpt4oMini: z.string().min(1),
    modelGpt41: z.string().min(1),
  }),

  awsBedrock: z.object({
    region: z.string().min(1),
    modelId: z.string().min(1),
  }),

  sessionS3Bucket: z.string().min(1),

  internalApiBaseUrl: z.string().url(),

  s3EndpointUrl: z.string().optional(),
});

// for CDK
export const envSchema = z.object({
  AZURE_OPENAI_API_KEY: z.string()
});

if ((import.meta as unknown as { main: boolean }).main) {
  const { zodToPydanticSettings } = await import("@repo/shared")
  zodToPydanticSettings(configSchema, { outputFile: "./api_algo/settings.py", });
}
