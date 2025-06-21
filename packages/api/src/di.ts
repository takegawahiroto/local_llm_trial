import { env } from "./config";

import { DIContainer } from "@pkshatechnology/onion-shared";
import { providers, deps } from "@pkshatechnology/toyota-kt-core";

// visible for testing
export const createDb = async (database: (typeof env)["DATABASE"]) => {
  if (database.type === "postgres") {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { Pool } = await import("pg");
    const pool = new Pool({
      connectionString: database.connectionString,
    });
    return drizzle(pool);
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    return drizzle(new PGlite(env.DATABASE.dataPath));
  }
};

export const createDIContainer = async () => {
  const db = await createDb(env.DATABASE);

  const container = new DIContainer();
  providers.Transaction.drizzlePg(db, container);
  providers.repositories.drizzlePg(container);
  providers.usecases(container, {
    basicAuth: { enableCache: true },
  });

  providers.ports.AIModulePort.api(container, { baseUrl: env.ALGO_API_BASE_URL });
  providers.ports.TextCorrectionPort.azureOpenAI(container, {
    azureOpenAIApiKey: env.AZURE_OPENAI_API_KEY,
    azureOpenAIEndpoint: env.AZURE_OPENAI_ENDPOINT,
    azureOpenAIModel: env.AZURE_OPENAI_MAIN_MODEL,
    azureOpenAIApiVersion: env.AZURE_OPENAI_API_VERSION,

    bucketName: env.TEXT_CORRECTION_CACHE_S3_URI.bucketName,
    cachePrefix: env.TEXT_CORRECTION_CACHE_S3_URI.prefix,

    s3EndpointUrl: env.S3_ENDPOINT_URL,
  });

  providers.ports.DocumentAnalysisQueue.mock(container);

  providers.ports.DocumentStorage.s3(container, {
    bucketName: env.DOCUMENT_STORAGE_S3_URI.bucketName,
    prefix: env.DOCUMENT_STORAGE_S3_URI.prefix,
    endpointUrl: env.S3_ENDPOINT_URL,
  });
  providers.ports.DocumentMetadataExtractor.pdfjs(container);

  return container;
};
