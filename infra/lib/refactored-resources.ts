import path from "path";
import * as cdk from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53"
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as events from "aws-cdk-lib/aws-events";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecr_assets from "aws-cdk-lib/aws-ecr-assets";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";

import { Construct } from "constructs";

import { schema, coreConfigSchema } from "@repo/core"
import { basicAuthInfoTable } from "@repo/basic-auth/infra/db-dynamodb"
import { DynamoDBTable } from "@repo/shared/infra/dynamodb";
import { S3Construct } from "@template/construct/s3-construct.js";
import { BatchConstruct } from "@template/construct/batch-construct/index.js";

import { z } from "zod";
import {
  apiEnvSchema as pythonApiEnvSchema,
  apiSecretSchema as pythonApiSecretSchema,
  parseDocumentEnvSchema,
  updateKnowledgeEnvSchema,
} from "@repo/python-app/config-schema"
import { apiEnvSchema, apiSecretSchema } from "@repo/api/config-schema";
import { EcsConstruct } from "@template/construct/ecs-construct/index.js";
import { ServiceConstruct } from "@template/construct/ecs-construct/service-construct.js";
import { execSync } from "child_process";

const projectRoot = (...args: string[]) => path.join(__dirname, "..", "..", ...args);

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
}: {
  scope: Construct,
  vpc: ec2.Vpc, // EIPを参照しており, IVpcでは動かない
  dns: route53.IHostedZone,
  envName: string,
  defaultRemovalPolicy: cdk.RemovalPolicy,
  destroyAllResourcesOnRemove?: boolean,
  azureOpenaiConfig: {
    endpoint: string;
    apiVersion: string;
    modelGpt4o: string;
    modelGpt41: string;
    modelGpt4oMini: string;
    apiKeySecretName: string;
  },
  azureSpeechConfig: {
    apikeySecretName: string;
    azureSpeechRegion: string;
  },
  apiSettings: {
    allowedCiders: string[];
    taskCount: number;
    domainName: string;
  }
}) => {

  // turbo pruneの実行
  execSync("pnpm prepare-docker", {
    cwd: projectRoot(),
    env: { ...process.env },
    shell: "/bin/bash"
  });

  const getNatgwIp = (vpc: ec2.Vpc): string[] => {
    // vpcにあるnat gatwayを全て取得する
    const natgws = vpc.node.findAll().filter(
      (child) => child instanceof cdk.aws_ec2.CfnNatGateway
    ) as cdk.aws_ec2.CfnNatGateway[];

    // natgatewayに付与されるallocationIdを取得
    const allocIds = natgws.map(gw => gw.allocationId);

    // ElasticIpを全て取得
    const eips = vpc.node.findAll().filter(
      (child) => child instanceof cdk.aws_ec2.CfnEIP
    ) as cdk.aws_ec2.CfnEIP[];

    // eipの中でnatgatwayに付与されているもののipアドレスを返す
    const ips = eips
      .filter(eip => allocIds.includes(eip.attrAllocationId))
      .map(eip => `${eip.attrPublicIp}/32`);

    return ips;
  };

  // @repo/coreのテーブルスキーマからDynamoDBのテーブルを作成する
  const tables = {
    "user-auth-info": basicAuthInfoTable,
    "user": schema.UserTable,
    "document": schema.DocumentTable,
    "chat-session": schema.ChatSessionTable,
  }

  const ddbTables = {} as { [P in keyof typeof tables]: dynamodb.Table };
  for (const [tableName, tableSchema] of Object.entries(tables)) {
    const ddbTableProps = ddbTablePropsFromSchema(tableSchema);
    const table = new dynamodb.Table(scope, `${tableName}Table`, {
      tableName: `${envName}-toyota-kt-${tableName}`,
      ...ddbTableProps.tableProps,
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: defaultRemovalPolicy,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
        recoveryPeriodInDays: 30,
      }
    });
    for (const gsi of ddbTableProps.gsiSettings) {
      table.addGlobalSecondaryIndex(gsi);
    }
    for (const lsi of ddbTableProps.lsiSettings) {
      table.addLocalSecondaryIndex(lsi);
    }
    ddbTables[tableName as keyof typeof tables] = table;
  }

  const bucket = new S3Construct(scope, "DataBucket", {
    bucketName: `${envName}-toyota-kt-data`,
    removalPolicy: defaultRemovalPolicy,
    autoDeleteObjects: destroyAllResourcesOnRemove === true,
  })

  // 共通設定
  const sessionS3PrefixTemplate = "session-data/%sessionId%";
  const knowledgeDashboardLatestJsonKey = "knowledge-dashboard/latest.json";
  const apiPort = 3000;

  // parseDocument バッチジョブ
  const documentParserConfig = parseDocumentEnvSchema.parse({
    AWS_BEDROCK_REGION: "us-east-1",
    AWS_BEDROCK_MODEL_ID_SONNET: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
    AZURE_OPENAI_API_VERSION: azureOpenaiConfig.apiVersion,
    AZURE_OPENAI_ENDPOINT: azureOpenaiConfig.endpoint,
    AZURE_OPENAI_MODEL_GPT41: azureOpenaiConfig.modelGpt41,
    INTERNAL_API_BASE_URL: `https://${apiSettings.domainName}`,
    SESSION_S3_BUCKET: bucket.bucketName,
    SESSION_S3_PREFIX_TEMPLATE: sessionS3PrefixTemplate,
  } satisfies z.infer<typeof parseDocumentEnvSchema>);

  const documentParseBatch = createParseDocumentBatch({
    envName: envName,
    vpc: vpc,
    dataBucket: bucket,
    scope: scope,
    environments: documentParserConfig,
  });

  bucket.grantReadWrite(documentParseBatch.jobRole);
  grantBedrockInvoke(documentParseBatch.jobRole);


  /// updateKnowledge バッチジョブ
  const updateKnowledgeConfig = updateKnowledgeEnvSchema.parse({
    AWS_BEDROCK_REGION: "us-east-1",
    AWS_BEDROCK_MODEL_ID_SONNET: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",

    OUTPUT_BUCKET_NAME: bucket.bucketName,
    OUTPUT_LATEST_JSON_KEY: knowledgeDashboardLatestJsonKey,

    INTERNAL_API_BASE_URL: `https://${apiSettings.domainName}`,
    SESSION_S3_BUCKET: bucket.bucketName,
    SESSION_S3_PREFIX_TEMPLATE: sessionS3PrefixTemplate,
  } satisfies z.infer<typeof updateKnowledgeEnvSchema>);


  const updateKnowledgeBatch = createUpdateKnowledgeBatch({
    envName: envName,
    vpc,
    enableScheduledTrigger: envName === "prod",
    environments: updateKnowledgeConfig,
    scope: scope,
  });
  bucket.grantReadWrite(updateKnowledgeBatch.jobRole);
  grantBedrockInvoke(updateKnowledgeBatch.jobRole);

  // @repo/coreの設定を外部から利用できるようにSSMパラメータストアに保存
  const coreConfig = coreConfigSchema.parse({
    aiModule: {
      endpointUrl: `http://localhost:8000/rpc`,
    },
    documentAnalysisQueue: {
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
    dynamoDBTableNames: {
      user: ddbTables["user"].tableName,
      document: ddbTables["document"].tableName,
      chatSession: ddbTables["chat-session"].tableName,
    },
    knowledgeRepository: {
      bucketName: bucket.bucketName,
      latestJsonFileKey: knowledgeDashboardLatestJsonKey,
    },
    basicAuthTableName: ddbTables["user-auth-info"].tableName,
    sessionData: {
      bucketName: bucket.bucketName,
      prefixTemplate: sessionS3PrefixTemplate,
    },
  } satisfies z.input<typeof coreConfigSchema>);
  const coreConfigParam = new cdk.aws_ssm.StringParameter(scope, "CoreConfigParameter", {
    parameterName: `/${envName}/toyota-kt/core-config`,
    stringValue: JSON.stringify(Object.fromEntries(Object.entries(coreConfig).sort())),
    tier: cdk.aws_ssm.ParameterTier.INTELLIGENT_TIERING,
  });
  cdk.Stack.of(scope).exportValue(coreConfigParam.parameterName, {
    name: `${envName}-CoreConfigParameterName`,
    description: "SSM Parameter Name for core configuration for cli usage",
  });

  // メインAPI
  const apiEnv = apiEnvSchema.parse({
    AZURE_SPEECH_REGION: azureSpeechConfig.azureSpeechRegion,
    PYTHON_API_HEALTH_CHECK_URL: `http://localhost:8000/health`,
    CORE_CONFIG_JSON: JSON.stringify(Object.fromEntries(Object.entries(coreConfig).sort())),
  } satisfies z.input<typeof apiEnvSchema>);
  const apiSecret = apiSecretSchema.parse({
    AZURE_OPENAI_API_KEY: azureOpenaiConfig.apiKeySecretName,
    AZURE_SPEECH_API_KEY: azureSpeechConfig.apikeySecretName,
  } satisfies z.input<typeof apiSecretSchema>);

  const pythonApiEnv = pythonApiEnvSchema.parse({
    AWS_BEDROCK_MODEL_ID_SONNET: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
    AWS_BEDROCK_REGION: "us-east-1",

    SESSION_S3_BUCKET: bucket.bucketName,
    SESSION_S3_PREFIX_TEMPLATE: sessionS3PrefixTemplate,

    AZURE_OPENAI_API_VERSION: azureOpenaiConfig.apiVersion,
    AZURE_OPENAI_ENDPOINT: azureOpenaiConfig.endpoint,
    AZURE_OPENAI_MODEL_GPT41: azureOpenaiConfig.modelGpt41,
    AZURE_OPENAI_MODEL_GPT4O: azureOpenaiConfig.modelGpt4o,
    AZURE_OPENAI_MODEL_GPT4O_MINI: azureOpenaiConfig.modelGpt4oMini,

    INTERNAL_API_BASE_URL: `http://localhost:${apiPort}`,
  } satisfies z.input<typeof pythonApiEnvSchema>);

  const pythonApiSecret = pythonApiSecretSchema.parse({
    AZURE_OPENAI_API_KEY: azureOpenaiConfig.apiKeySecretName,
  } satisfies z.input<typeof pythonApiSecretSchema>);

  const ecsCluster = new EcsConstruct(scope, "V2EcsCluster", {
    vpc: vpc,
    clusterName: `${envName}-toyota-kt-cluster`,
  });

  const apiService = createApiService(scope, "V2ApiService", {
    family: `${envName}-toyota-kt-api-v2`,
    ecsCluster: ecsCluster,
    allowedCiders: apiSettings.allowedCiders,
    envName: envName,
    count: apiSettings.taskCount,
    dns: dns,
    domainName: apiSettings.domainName,
    natGetwayIps: getNatgwIp(vpc),
    defaultRemovalPolicy: defaultRemovalPolicy,
    apiEnv,
    apiSecret,
    pythonApiEnv,
    pythonApiSecret,
  });

  bucket.grantReadWrite(apiService.service.taskDefinition.taskRole);
  Object.values(ddbTables).forEach(table => {
    table.grantReadWriteData(apiService.service.taskDefinition.taskRole);
  });
  grantBedrockInvoke(apiService.service.taskDefinition.taskRole);
  documentParseBatch.jobDef.grantSubmitJob(apiService.service.taskDefinition.taskRole, documentParseBatch.batch.jobQueue);

  return {
    ddbTables,
    bucket,
    documentParseBatch,
    updateKnowledgeBatch,
    ecsCluster,
    apiService,
  }
}

const createParseDocumentBatch = ({
  scope,
  envName,
  vpc,
  environments,
}: {
  scope: Construct,
  envName: string,
  vpc: ec2.IVpc,
  dataBucket: s3.Bucket,
  environments: Record<string, string>
}) => {
  const batch = new BatchConstruct(scope, "ParseDocumentBatch", {
    vpc: vpc,
    architecture: "x86",
    maxvCpu: 16,
    isFargate: true,
  })

  const jobRole = new iam.Role(scope, "ParseDocumentBatchRole", {
    assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
  });

  const jobDef = batch.addJobDefinition({
    name: `${envName}-parse-document`,
    container: {
      image: createAppImage({ target: "python-app" }),
      cpu: 4,
      memory: 10240,
      jobRole: jobRole,
      environment: environments,
      command: [
        "bash",
        "run-batch.sh",
        "parse_document",
        "Ref::args"
      ]
    },
    timeout: cdk.Duration.hours(1),
  });

  return {
    batch,
    jobRole,
    jobDef,
  }
}

const createUpdateKnowledgeBatch = ({
  scope,
  envName,
  vpc,
  enableScheduledTrigger,
  environments,
}: {
  scope: Construct,
  envName: string,
  vpc: ec2.IVpc,
  enableScheduledTrigger: boolean,
  environments: Record<string, string>
}) => {
  const batch = new BatchConstruct(scope, "UpdateKnowledgeBatch",
    {
      vpc: vpc,
      architecture: "x86",
      maxvCpu: 16,
      isFargate: true,
    })

  const jobRole = new iam.Role(scope, "UpdateKnowledgeBatchJobRole", {
    assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
  });

  const jobDef = batch.addJobDefinition({
    name: `${envName}-update-knowledge`,
    container: {
      image: createAppImage({ target: "python-app" }),
      cpu: 2,
      memory: 8192,
      jobRole: jobRole,
      environment: environments,
      command: [
        "bash",
        "run-batch.sh",
        "update_knowledge",
      ]
    },
    timeout: cdk.Duration.hours(2),
  });

  if (enableScheduledTrigger) {
    const knowhowLambdaEventRule = new events.Rule(scope, "UpdateKnowledgeBatchTriggerRule", {
      schedule: events.Schedule.cron({
        minute: "0",
        hour: "15",     // JST 0:00 → UTC 15:00
        weekDay: "2-6", // 火曜〜土曜のJST 0:00
      }),
      description: "Update knowledge batch lambda trigger runs at 0:00, Tuesday to Saturday",
    });
    knowhowLambdaEventRule.addTarget(new targets.BatchJob(
      batch.jobQueue.jobQueueArn,
      batch.jobQueue,
      jobDef.jobDefinitionArn,
      jobDef,
    ))
  }

  return {
    batch,
    jobRole,
    jobDef,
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
  return ecs.ContainerImage.fromAsset(projectRoot("out", target), {
    target: target,
    file: "./Dockerfile",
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
    apiEnv: z.infer<typeof apiEnvSchema>;
    apiSecret: z.infer<typeof apiSecretSchema>;
    pythonApiEnv: z.infer<typeof pythonApiEnvSchema>;
    pythonApiSecret: z.infer<typeof pythonApiSecretSchema>;
    defaultRemovalPolicy: cdk.RemovalPolicy;
  },
) => {
  const secretsCache: Record<string, ecs.Secret> = {};
  const toSecret = <T extends Record<string, string>>(object: T) => {
    return Object.fromEntries(
      Object.entries(object).map(([key, value]) => {
        const secret = secretsCache[key] ?? ecs.Secret.fromSecretsManager(
          cdk.aws_secretsmanager.Secret.fromSecretNameV2(scope, `${id}-${key}Secret`, value)
        );
        secretsCache[key] = secret;
        return [key, secret];
      })
    );
  }

  const logGroup = new cdk.aws_logs.LogGroup(scope, "ApiLogGroup", {
    logGroupName: `/aws/ecs/${props.envName}-toyota-kt-api`,
    removalPolicy: props.defaultRemovalPolicy,
  });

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
    port: props.apiEnv.PORT,
    environment: Object.fromEntries(Object.entries(props.apiEnv).map(([key, value]) => [key, String(value)])),
    secrets: toSecret(props.apiSecret),
    logDriver: ecs.LogDrivers.awsLogs({
      streamPrefix: "Api",
      logGroup: logGroup,
    }),
    healthCheckPath: "/health",
    healthCheckGracePeriod: cdk.Duration.minutes(5),
    albAllowedPublicCidrs: props.allowedCiders,
    domainName: props.domainName,
    domainZone: props.dns,
  });

  service.service.taskDefinition.addContainer("PythonApiContainer", {
    image: createAppImage({ target: "python-app" }),
    environment: Object.fromEntries(Object.entries(props.pythonApiEnv).map(([key, value]) => [key, String(value)])),
    secrets: toSecret(props.pythonApiSecret),
    logging: ecs.LogDrivers.awsLogs({
      streamPrefix: "PythonApi",
      logGroup,
    }),
  });
  service.service.listener.addTargetGroups("InternalApiTarget", {
    targetGroups: [service.service.targetGroup],
    priority: 10,
    conditions: [
      elbv2.ListenerCondition.pathPatterns(["/internal-api"]),
      elbv2.ListenerCondition.sourceIps(props.natGetwayIps),
    ],
  })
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

  for (const ip of props.natGetwayIps) {
    service.service.loadBalancer.connections.allowFrom(
      ec2.Peer.ipv4(ip),
      ec2.Port.HTTPS,
    );
  }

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
