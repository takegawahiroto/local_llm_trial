import path from "path";

import * as cdk from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53"
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as events from "aws-cdk-lib/aws-events";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecr_assets from "aws-cdk-lib/aws-ecr-assets";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";

import { Construct } from "constructs";

import { schema } from "@repo/core"
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb"
import { DynamoDBTable } from "@repo/shared/infra/dynamodb";
import { S3Construct } from "@template/construct/s3-construct";
import { BatchConstruct } from "@template/construct/batch-construct";

import { z } from "zod";
import { configSchema as pythonApiConfigSchema, envSchema as pythonApiEnvSchema } from "@repo/python-api/config-schema"
import { configSchema as documentParserConfigSchema } from "@repo/document-parser/config-schema";
import { apiConfigSchema, apiEnvSchema } from "@repo/api/config-schema";
import { EcsConstruct } from "@template/construct/ecs-construct";
import { ServiceConstruct } from "@template/construct/ecs-construct/service-construct";

const projectRoot = (...args: string[]) => path.join(__dirname, "../..", ...args);

export const createRefactoredResources = ({
  scope,
  vpc,
  dns,
  envName,
  defaultRemovalPolicy,
  azureOpenaiConfig,
  azureSpeechConfig,
  destroyAllResourcesOnRemove = false,
  apiSettings,
  azureSpeechApiKeySecretName,
  azureOpenAiApiKeySecretName,
}: {
  scope: Construct,
  vpc: ec2.IVpc,
  dns: route53.IHostedZone,
  envName: string,
  defaultRemovalPolicy: cdk.RemovalPolicy,
  destroyAllResourcesOnRemove?: boolean,
  azureOpenaiConfig: Omit<z.infer<typeof pythonApiConfigSchema>["azureOpenai"], "apiKey">,
  azureSpeechConfig: Pick<z.infer<typeof apiConfigSchema>, "azureSpeechRegion">,
  azureSpeechApiKeySecretName: string,
  azureOpenAiApiKeySecretName: string,
  apiSettings: {
    allowedCiders: string[];
    taskCount: number;
    natGetwayIps: string[];
    domainName: string;
  }
}) => {
  const tables = {
    "user-auth-info": basicAuthInfoTable,
    "user": schema.UserTable,
    "document": schema.DocumentTable,
    "chat-session": schema.ChatSessionTable,
    "chat-message": schema.ChatMessageTable,
  }

  const ddbTables = {} as { [P in keyof typeof tables]: dynamodb.Table };
  for (const [tableName, tableSchema] of Object.entries(tables)) {
    const ddbTableProps = ddbTablePropsFromSchema(tableSchema);
    const table = new dynamodb.Table(scope, `${tableName}Table`, {
      tableName: `${envName}-toyota-kt-${tableName}`,
      ...ddbTableProps.tableProps,
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
    });
    ddbTables[tableName as keyof typeof tables] = table;
  }

  const bucket = new S3Construct(scope, "DataBucket", {
    bucketName: `${envName}-toyota-kt-data`,
    removalPolicy: defaultRemovalPolicy,
    autoDeleteObjects: destroyAllResourcesOnRemove === true,
  })

  const apiPort = 3000;
  const internalApiBaseUrl = `http://localhost:${apiPort}`;
  const documentParserConfig = documentParserConfigSchema.parse({
    awsBedrock: {
      region: "us-east-1",
      modelIdSonnet: "anthropic.claude-3-7-sonnet-20250219-v1",
    },
    internalApiBaseUrl,
  } satisfies z.infer<typeof documentParserConfigSchema>);

  const documentParseConfigParam = new cdk.aws_ssm.StringParameter(scope, "DocumentParseConfigParameter", {
    parameterName: `/${envName}/toyota-kt/document-parse-config`,
    stringValue: JSON.stringify(documentParserConfig, null, 2),
  });

  const documentParseBatch = createDocumentParseBatch({
    envName: envName,
    vpc: vpc,
    dataBucket: bucket,
    scope: scope,
    ssmParameterName: documentParseConfigParam.parameterName,
  });

  const knowhowManagementBatch = createKnowhowManagementBatch({
    envName: envName,
    vpc,
    dataBucket: bucket,
    enableScheduledTrigger: envName === "prod",
    scope: scope,
  });

  const apiConfig = apiConfigSchema.parse({
    internalApiBaseUrl,
    aiModule: {
      baseUrl: `http://localhost:8000`,
    },
    documentAnalysisQueue: {
      bedrockRegion: "us-east-1",
      bedrockModelId: "anthropic.claude-3-7-sonnet-20250219-v1",
      jobDefinition: documentParseBatch.jobDef.jobDefinitionArn,
      jobQueue: documentParseBatch.batch.jobQueue.jobQueueArn,
    },
    documentStorage: {
      bucketName: bucket.bucketName,
      prefix: "documents",
    },
    textCorrection: {
      azureOpenAIEndpoint: azureOpenaiConfig.endpoint,
      azureOpenAIApiVersion: azureOpenaiConfig.apiVersion,
      azureOpenAIModel: azureOpenaiConfig.modelGpt41,
      cacheBucketName: bucket.bucketName,
      cachePrefix: "text-correction-cache",
      type: "azure-openai",
    },
    port: apiPort,
    dynamoDBTableNames: {
      user: ddbTables["user"].tableName,
      document: ddbTables["document"].tableName,
      chatSession: ddbTables["chat-session"].tableName,
      chatMessage: ddbTables["chat-message"].tableName,
    },
    basicAuthTableName: ddbTables["user-auth-info"].tableName,
    azureSpeechRegion: azureSpeechConfig.azureSpeechRegion,
  } satisfies z.input<typeof apiConfigSchema>);
  const apiConfigParameter = new cdk.aws_ssm.StringParameter(scope, "ApiConfigParameter", {
    parameterName: `/${envName}/toyota-kt/api-config`,
    stringValue: JSON.stringify(apiConfig, null, 2),
  });

  const pythonApiConfig = pythonApiConfigSchema.parse({
    awsBedrock: {
      region: "us-east-1",
      modelId: "anthropic.claude-3-7-sonnet-20250219-v1",
    },
    azureOpenai: azureOpenaiConfig,
    sessionS3Bucket: bucket.bucketName,
    internalApiBaseUrl,
  } satisfies z.input<typeof pythonApiConfigSchema>);
  const pythonApiConfigParameter = new cdk.aws_ssm.StringParameter(scope, "PythonApiConfigParameter", {
    parameterName: `/${envName}/toyota-kt/python-api-config`,
    stringValue: JSON.stringify(pythonApiConfig, null, 2),
  });

  const ecsCluster = new EcsConstruct(scope, "EcsCluster", {
    vpc: vpc,
    clusterName: `${envName}-toyota-kt-cluster`,
  });
  const apiService = createApiService(scope, "ApiService", {
    family: `${envName}-toyota-kt-api`,
    ecsCluster: ecsCluster,
    allowedCiders: apiSettings.allowedCiders,
    envName: envName,
    count: apiSettings.taskCount,
    dns: dns,
    apiConfigParameterName: apiConfigParameter.parameterName,
    pythonApiConfigParameterName: pythonApiConfigParameter.parameterName,
    domainName: apiSettings.domainName,
    natGetwayIps: apiSettings.natGetwayIps,
    azureOpenAiApiKeySecretName: azureOpenAiApiKeySecretName,
    azureSpeechApiKeySecretName: azureSpeechApiKeySecretName,
  });

  return {
    ddbTables,
    bucket,
    documentParseBatch,
    knowhowManagementBatch,
    apiConfigParameter,
    pythonApiConfigParameter,
    ecsCluster,
    apiService,
  }
}

const createDocumentParseBatch = ({
  scope,
  envName,
  vpc,
  dataBucket,
  ssmParameterName
}: {
  scope: Construct,
  envName: string,
  vpc: ec2.IVpc,
  dataBucket: s3.Bucket,
  ssmParameterName: string,
}) => {
  const batch = new BatchConstruct(scope, "DocumentParseBatch", {
    vpc: vpc,
    architecture: "x86",
    maxvCpu: 16,
    isFargate: true,
  })

  const jobRole = new iam.Role(scope, "DocumentParseBatchJobRole", {
    assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
  });

  const jobDef = batch.addJobDefinition({
    name: `${envName}-document-parse`,
    container: {
      image: createAppImage({ target: "document-parser" }),
      cpu: 4,
      memory: 10240,
      jobRole: jobRole,
      environment: {
        SSM_PARAMETER_NAME: ssmParameterName,
      }
    },
    timeout: cdk.Duration.hours(1),
  });

  dataBucket.grantReadWrite(jobRole);
  grantBedrockInvoke(jobRole);

  return {
    batch,
    jobRole,
    jobDef,
  }
}

const createKnowhowManagementBatch = ({
  scope,
  envName,
  vpc,
  dataBucket,
  enableScheduledTrigger,
}: {
  scope: Construct,
  envName: string,
  vpc: ec2.IVpc,
  dataBucket: s3.Bucket,
  enableScheduledTrigger: boolean,
}) => {
  const batch = new BatchConstruct(scope, "KnowhowManagementBatch", {
    vpc: vpc,
    architecture: "x86",
    maxvCpu: 16,
    isFargate: true,
  })

  const jobRole = new iam.Role(scope, "KnowhowManagementBatchJobRole", {
    assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
  });

  const jobDef = batch.addJobDefinition({
    name: `${envName}-knowhow-management`,
    container: {
      image: createAppImage({ target: "knowhow-management" }),
      cpu: 2,
      memory: 8192,
      jobRole: jobRole,
      environment: {
        KNOWHOW_BUCKET_NAME: dataBucket.bucketName,
      },
    },
    timeout: cdk.Duration.hours(2),
  });

  dataBucket.grantReadWrite(jobRole);
  grantBedrockInvoke(jobRole);

  const triggerLambda = new lambda.Function(scope, "KnowhowBatchTriggerLambda", {
    runtime: lambda.Runtime.PYTHON_3_10,
    handler: "lambda_main.lambda_handler",
    code: lambda.Code.fromAsset(path.join(__dirname, "../../app/knowhow_batch_trriger")),
    memorySize: 128,
    timeout: cdk.Duration.minutes(3),
    environment: {
      KNOWHOW_JOB_QUEUE: batch.jobQueue.jobQueueName,
      KNOWHOW_JOB_DEFINITION: jobDef.jobDefinitionArn,
    },
  });
  if (enableScheduledTrigger) {
    const knowhowLambdaEventRule = new events.Rule(scope, "KnowhowBatchTriggerRule", {
      schedule: events.Schedule.cron({
        minute: "0",
        hour: "15",     // JST 0:00 → UTC 15:00
        weekDay: "2-6", // 火曜〜土曜のJST 0:00
      }),
      description: "Knowhow batch lambda trigger runs at 0:00, Tuesday to Saturday",
    });
    knowhowLambdaEventRule.addTarget(new targets.LambdaFunction(triggerLambda));
  }

  return {
    batch,
    jobRole,
    jobDef,
    triggerLambda,
  }
};

const grantBedrockInvoke = (role: iam.IRole) => {
  const account = cdk.Stack.of(role).account;
  role.addToPrincipalPolicy(new iam.PolicyStatement({
    actions: ["bedrock:InvokeModel", "bedrock:ListFoundationModels"],
    resources: [
      `arn:aws:bedrock:us-east-1:${account}:inference-profile/us.anthropic.claude-3-7-sonnet-20250219-v1:0`,
      "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
      "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
      "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
    ],
  }));
}

const createAppImage = ({
  target
}: {
  target: string
}) => {
  const isCi = process.env.CI !== undefined;
  const dockerCacheConfig: Partial<ecr_assets.DockerImageAssetOptions> = isCi
    ? {
      cacheFrom: [{ type: "gha" }],
      cacheTo: { type: "gha", params: { mode: "max" } },
    }
    : {};
  return ecs.ContainerImage.fromAsset(projectRoot(), {
    target: target,
    file: "Dockerfile",
    platform: ecr_assets.Platform.LINUX_AMD64,
    outputs: ["type=docker"],
    ...dockerCacheConfig,
  });
}

const createApiService = (
  scope: Construct,
  id: string,
  props: {
    family: string;
    ecsCluster: EcsConstruct;
    allowedCiders: string[];
    envName: string;
    count: number;
    dns: route53.IHostedZone;
    domainName: string;
    natGetwayIps: string[];
    apiConfigParameterName: string;
    pythonApiConfigParameterName: string;
    azureOpenAiApiKeySecretName: string;
    azureSpeechApiKeySecretName: string;
  },
) => {
  const toSecret = <T extends Record<string, string>>(object: T) => {
    return Object.fromEntries(
      Object.entries(object).map(([key, value]) => [key, ecs.Secret.fromSecretsManager(
        cdk.aws_secretsmanager.Secret.fromSecretNameV2(scope, `${id}-${key}Secret`, value)
      )])
    );
  }

  const service = new ServiceConstruct(scope, id, {
    deployCheckProviderServiceToken: props.ecsCluster.deployCheckProvider.serviceToken,
    family: props.family,
    type: "fargate",
    cluster: props.ecsCluster.cluster,
    image: createAppImage({ target: "api" }),
    memory: 2048,
    cpu: 1024,
    count: props.count,
    fastDeploy: true,
    port: 8000,
    environment: {
      SSM_PARAMETER_NAME: props.apiConfigParameterName,
    },
    secrets: toSecret(apiEnvSchema.parse({
      AZURE_OPENAI_API_KEY: props.azureOpenAiApiKeySecretName,
      AZURE_SPEECH_API_KEY: props.azureSpeechApiKeySecretName,
    } satisfies z.input<typeof apiEnvSchema>)),
    healthCheckPath: "/health",
    healthCheckGracePeriod: cdk.Duration.minutes(5),
    albAllowedPublicCidrs: props.allowedCiders,
    domainName: props.domainName,
    domainZone: props.dns,
  });

  service.service.taskDefinition.addContainer("PythonApiContainer", {
    image: createAppImage({ target: "python-api" }),
    environment: {
      SSM_PARAMETER_NAME: props.pythonApiConfigParameterName,
    },
    secrets: toSecret(pythonApiEnvSchema.parse({
      AZURE_OPENAI_API_KEY: props.azureOpenAiApiKeySecretName,
    } satisfies z.input<typeof pythonApiEnvSchema>)),
  });
  const internalTarget = service.service.listener.addTargets("InternalApiTarget", {
    conditions: [
      elbv2.ListenerCondition.pathPatterns(["/internal-api"]),
      elbv2.ListenerCondition.sourceIps(props.natGetwayIps),
    ],
    priority: 10,
  });
  internalTarget.addTarget(service.service.service);

  service.service.listener.addAction("DenyInternalAction", {
    conditions: [
      elbv2.ListenerCondition.pathPatterns(["/internal-api"]),
    ],
    action: elbv2.ListenerAction.fixedResponse(403, {
      contentType: "text/plain",
      messageBody: "Access Denied",
    }),
    priority: 20,
  });

  return service;
}

const ddbTablePropsFromSchema = (schema: DynamoDBTable) => {
  const typeMap = {
    "S": dynamodb.AttributeType.STRING,
    "N": dynamodb.AttributeType.NUMBER,
    "B": dynamodb.AttributeType.BINARY,
  }
  const projectionTypeMap = {
    "ALL": dynamodb.ProjectionType.ALL,
    "KEYS_ONLY": dynamodb.ProjectionType.KEYS_ONLY,
    "INCLUDE": dynamodb.ProjectionType.INCLUDE,
  }

  const tableProps: dynamodb.TableProps = {
    partitionKey: { name: schema.PK.name, type: typeMap[schema.PK.type] },
    sortKey: schema.SK ? { name: schema.SK.name, type: typeMap[schema.SK.type] } : undefined,
  };

  const parseKeySchemaElement = (x: unknown): { AttributeName: string } => {
    if (typeof x === "object" && x !== null && "AttributeName" in x) {
      return x as { AttributeName: string };
    }
    throw new Error(`KeySchemaElement must have AttributeName defined, but got: ${JSON.stringify(x)}`);
  }

  const gsiSettings: dynamodb.GlobalSecondaryIndexProps[] = [];
  for (const gsi of schema.input.GlobalSecondaryIndexes ?? []) {
    if (!gsi.IndexName) {
      throw new Error(`GlobalSecondaryIndex must have IndexName defined., but got: ${JSON.stringify(gsi)}`);
    }
    const pk = parseKeySchemaElement(gsi.KeySchema?.find((key) => key.KeyType === "HASH"));
    const sk = gsi.KeySchema?.find((key) => key.KeyType === "RANGE");
    const skParsed = sk ? parseKeySchemaElement(sk) : undefined;

    const attributeMap = schema.input.AttributeDefinitions?.reduce((acc, attr) => {
      if (!attr.AttributeName || !attr.AttributeType) {
        throw new Error(`AttributeDefinitions must have AttributeName and AttributeType defined, but got: ${JSON.stringify(attr)}`);
      }
      acc[attr.AttributeName] = typeMap[attr.AttributeType];
      return acc;
    }, {} as Record<string, dynamodb.AttributeType>) ?? {};

    gsiSettings.push({
      indexName: gsi.IndexName,
      partitionKey: { name: pk.AttributeName, type: attributeMap[pk.AttributeName] },
      sortKey: skParsed ? { name: skParsed.AttributeName, type: attributeMap[skParsed.AttributeName] } : undefined,
      projectionType: gsi.Projection?.ProjectionType ? projectionTypeMap[gsi.Projection.ProjectionType] : undefined,
      nonKeyAttributes: gsi.Projection?.NonKeyAttributes,
      readCapacity: gsi.ProvisionedThroughput?.ReadCapacityUnits,
      writeCapacity: gsi.ProvisionedThroughput?.WriteCapacityUnits,
    });
  }

  const lsiSettings: dynamodb.LocalSecondaryIndexProps[] = [];
  for (const lsi of schema.input.LocalSecondaryIndexes ?? []) {
    if (!lsi.IndexName) {
      throw new Error(`LocalSecondaryIndex must have IndexName defined., but got: ${JSON.stringify(lsi)}`);
    }
    const sk = parseKeySchemaElement(lsi.KeySchema?.find((key) => key.KeyType === "RANGE"));

    const attributeMap = schema.input.AttributeDefinitions?.reduce((acc, attr) => {
      if (!attr.AttributeName || !attr.AttributeType) {
        throw new Error(`AttributeDefinitions must have AttributeName and AttributeType defined, but got: ${JSON.stringify(attr)}`);
      }
      acc[attr.AttributeName] = typeMap[attr.AttributeType];
      return acc;
    }, {} as Record<string, dynamodb.AttributeType>) ?? {};

    lsiSettings.push({
      indexName: lsi.IndexName,
      sortKey: { name: sk.AttributeName, type: attributeMap[sk.AttributeName] },
      projectionType: lsi.Projection?.ProjectionType ? projectionTypeMap[lsi.Projection.ProjectionType] : undefined,
      nonKeyAttributes: lsi.Projection?.NonKeyAttributes,
    });
  }

  return {
    tableProps,
    gsiSettings,
    lsiSettings,
  }

}
