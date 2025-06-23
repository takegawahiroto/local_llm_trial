import { providers } from "@repo/core";
import { DIContainer } from "@repo/shared";
import { env, Env } from "./config.js";

// visible for testing
export const registerDb = async (
  container: DIContainer,
  database: (typeof env)["DATABASE"],
  ddbTableNames: Env["DYNAMODB_TABLE_NAMES"],
) => {
  if (database.type === "postgres") {
    // const { drizzle } = await import("drizzle-orm/node-postgres");
    // const { Pool } = await import("pg");
    // const pool = new Pool({
    //   connectionString: database.connectionString,
    // });
    // const db = drizzle(pool);
    // providers.transaction.drizzle(db);
    throw new Error("Transaction management is not implemented for Postgres yet");
  } else if (database.type === "pglite") {
    // const { PGlite } = await import("@electric-sql/pglite");
    // const { drizzle } = await import("drizzle-orm/pglite");
    // const db = drizzle(new PGlite(env.DATABASE.dataPath));
    // providers.transaction.drizzle(db);
    // providers. // db
    throw new Error("Transaction management is not implemented for Postgres yet");
  } else if (database.type === "dynamodb") {
    const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
    const { DynamoDBDocument } = await import("@aws-sdk/lib-dynamodb");
    console.log("Using DynamoDB with table names:", database);
    const client = new DynamoDBClient({
      region: database.region,
      endpoint: database.endpointUrl,
    });
    const db = DynamoDBDocument.from(client);
    providers.transaction.dynamodb(db, container);
    if (!ddbTableNames) {
      throw new Error("DynamoDB table names must be provided in the environment variables");
    }
    providers.repositories.dynamodb(container, ddbTableNames);
    return;
  }
  throw new Error("Unsupported database type for DynamoDB");
};

export const createDIContainer = async () => {
  const container = new DIContainer();
  await registerDb(container, env.DATABASE, env.DYNAMODB_TABLE_NAMES);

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
