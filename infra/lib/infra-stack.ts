import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as batch from "aws-cdk-lib/aws-batch";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr_assets from "aws-cdk-lib/aws-ecr-assets";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as events from "aws-cdk-lib/aws-events";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as targets from "aws-cdk-lib/aws-events-targets";
import { Construct } from "constructs";

import { execSync } from "node:child_process";

import type { StackParams } from "./env";

import { CicdConstruct } from "@template/construct/cicd-construct";
import { DnsConstruct } from "@template/construct/dns-construct";
import { EcsConstruct } from "@template/construct/ecs-construct";
import { ServiceConstruct } from "@template/construct/ecs-construct/service-construct";
import { WafConstruct, WafScope } from "@template/construct/waf-construct";
import type { DockerImageAssetOptions } from "aws-cdk-lib/aws-ecr-assets";
import { HostedZone, type IHostedZone } from "aws-cdk-lib/aws-route53";
import { createRefactoredResources } from "./refactored-resources";

interface ToyotaKtStackProps extends cdk.StackProps {
  systemName: string;
  envName: string;
  params: StackParams;
}

export class ToyotaKtStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ToyotaKtStackProps) {
    super(scope, id, props);

    const defaultRemovalPolicy = props.params.destroyAllResourcesOnRemove
      ? cdk.RemovalPolicy.DESTROY
      : cdk.RemovalPolicy.RETAIN;

    const dns = (() => {
      if (props.params.dns.reuseHostedZone) {
        return HostedZone.fromLookup(this, "Dns", {
          domainName: props.params.dns.zoneName,
        });
      }

      const dns = new DnsConstruct(this, "Dns", {
        zoneName: props.params.dns.zoneName,
      });
      dns.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN); // ドメイン申請しているため誤削除対策でRETAIN
      return dns as IHostedZone;
    })();

    const vpcCider = props.params.vpc.cidrBlock ?? "10.100.0.0/16";
    const vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr(vpcCider),
      maxAzs: props.params.vpc.maxAzs,
      natGateways: props.params.vpc.natGateways,

      subnetConfiguration: [
        {
          cidrMask: 24,
          name: "Public",
          subnetType: ec2.SubnetType.PUBLIC,
        },
        {
          cidrMask: 24,
          name: "Private",
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
        },
      ],
    });

    // ====================
    // dynamoDB
    // ====================
    const usersTable = new dynamodb.Table(this, "UsersTable", {
      tableName: `${props.envName}-toyota-kt-users`,
      partitionKey: { name: "username", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: defaultRemovalPolicy,
    });

    const knowhowCachesTable = new dynamodb.Table(this, "KnowhowCachesTable", {
      tableName: `${props.envName}-toyota-kt-knowhow-caches`,
      partitionKey: { name: "id", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: defaultRemovalPolicy,
    });


    // ====================
    // S3
    // ====================
    const sessionDataBucket = new s3.Bucket(this, "SessionDataBucket", {
      bucketName: `${props.envName}-toyota-kt-session-data`,
      versioned: true,
      removalPolicy: defaultRemovalPolicy,
      autoDeleteObjects: props.params.destroyAllResourcesOnRemove === true,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(365),
        },
      ],
    });
    const documentBucket = new s3.Bucket(this, "DocumentBucket", {
      bucketName: `${props.envName}-toyota-kt-document`,
      versioned: true,
      removalPolicy: defaultRemovalPolicy,
      autoDeleteObjects: props.params.destroyAllResourcesOnRemove === true,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(365),
        },
      ],
    });
    const knowhowBucket = new s3.Bucket(this, "KnowhowBucket", {
      bucketName: `${props.envName}-toyota-kt-knowhow`,
      versioned: true,
      removalPolicy: defaultRemovalPolicy,
      autoDeleteObjects: props.params.destroyAllResourcesOnRemove === true,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(365),
        },
      ],
    });

    // ====================
    // Batch
    // ====================
    const batchExecutionRole = new iam.Role(this, "DocumentParseBatchExecutionRole", {
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AmazonECSTaskExecutionRolePolicy"),
      ],
    });
    documentBucket.grantReadWrite(batchExecutionRole);
    knowhowBucket.grantReadWrite(batchExecutionRole);

    batchExecutionRole.addToPolicy(new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel", "bedrock:ListFoundationModels"],
      resources: [
        `arn:aws:bedrock:us-east-1:${this.account}:inference-profile/us.anthropic.claude-3-7-sonnet-20250219-v1:0`,
        "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
        "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
        "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
      ],
    }));

    // OpenAI/TTSのAPIキー保存用のシークレットは手動作成したものを利用
    const azureTtsKey = secretsmanager.Secret.fromSecretNameV2(
      this,
      "azureTtsKey",
      props.params.demoApi.azureSpeachApiKeySecretName,
    );
    const azureOpenAiKey = secretsmanager.Secret.fromSecretNameV2(
      this,
      "AzureOpenAiKey",
      props.params.demoApi.azureOpenaiApiKeySecretName,
    );

    // ドキュメントパース用のバッチ
    const documentParseBatchImage = new ecr_assets.DockerImageAsset(this, "DocumentParseBatchImage", {
      directory: path.join(__dirname, "../../app"),
      file: "Dockerfile.doc-parser",
      platform: ecr_assets.Platform.LINUX_AMD64,
      outputs: ["type=docker"],
    },
    );

    const computeEnv = new batch.FargateComputeEnvironment(this, "DocumentParseBatchComputeEnvV2", {
      vpc,
      maxvCpus: 20,
    });

    const jobQueue = new batch.JobQueue(this, "DocumentParseJobQueue", {
      computeEnvironments: [
        {
          computeEnvironment: computeEnv,
          order: 1,
        },
      ],
      priority: 1,
    });

    const jobDefinition = new batch.EcsJobDefinition(this, "DocumentParseJobDefinition", {
      container: new batch.EcsFargateContainerDefinition(this, "DocumentParseContainerDef", {
        image: ecs.ContainerImage.fromDockerImageAsset(documentParseBatchImage),
        command: ["python", "document_parser/main.py"],
        memory: cdk.Size.mebibytes(10240),
        cpu: 4,
        executionRole: batchExecutionRole,
        jobRole: batchExecutionRole,
        environment: {
          AWS_CLAUDE_REGION: "us-east-1",
          AWS_CLAUDE_MODEL_SONNET: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
          AZURE_OPENAI_ENDPOINT: props.params.demoApi.azureOpenAiEndpoint,
          AZURE_OPENAI_API_VERSION: props.params.demoApi.openaiApiVersion,
          AZURE_OPENAI_MODEL_GPT41: props.params.demoApi.openaiModelGpt41,
        },
        secrets: {
          AZURE_OPENAI_API_KEY: ecs.Secret.fromSecretsManager(azureOpenAiKey),
        },
      }),
      retryAttempts: 1,
      timeout: cdk.Duration.hours(1),
    });

    // ノウハウ可視化用バッチ
    const knowhowBatchImage = new ecr_assets.DockerImageAsset(this, "KnowhowManagementBatchImage", {
      directory: path.join(__dirname, "../../app"),
      file: "Dockerfile.knowhow-management",
      platform: ecr_assets.Platform.LINUX_AMD64,
      outputs: ["type=docker"],
    });

    const knowhowComputeEnv = new batch.FargateComputeEnvironment(this, "KnowhowBatchComputeEnv", {
      vpc,
    });

    const knowhowJobQueue = new batch.JobQueue(this, "KnowhowJobQueue", {
      computeEnvironments: [
        {
          computeEnvironment: knowhowComputeEnv,
          order: 1,
        },
      ],
      priority: 1,
    });

    const knowhowJobDefinition = new batch.EcsJobDefinition(this, "KnowhowJobDefinition", {
      container: new batch.EcsFargateContainerDefinition(this, "KnowhowContainerDef", {
        image: ecs.ContainerImage.fromDockerImageAsset(knowhowBatchImage),
        command: ["python", "knowhow_management/main.py"],
        memory: cdk.Size.mebibytes(8192),
        cpu: 2,
        executionRole: batchExecutionRole,
        jobRole: batchExecutionRole,
        environment: {
          SESSION_BUCKET: sessionDataBucket.bucketName,
          KNOWHOW_BUCKET: knowhowBucket.bucketName,
          KNOWHOW_CACHES_TABLE: knowhowCachesTable.tableName,
          AWS_CLAUDE_REGION: "us-east-1",
          AWS_CLAUDE_MODEL_SONNET: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
        },
      }),
      retryAttempts: 1,
      timeout: cdk.Duration.hours(2),
    });

    // ====================
    // Lambda: Knowhow Batch Trigger
    // ====================
    const knowhowBatchTriggerLambda = new lambda.Function(this, "KnowhowBatchTriggerLambda", {
      runtime: lambda.Runtime.PYTHON_3_10,
      handler: "lambda_main.lambda_handler",
      code: lambda.Code.fromAsset(path.join(__dirname, "../../app/knowhow_batch_trriger")),
      memorySize: 128,
      timeout: cdk.Duration.minutes(3),
      environment: {
        KNOWHOW_JOB_QUEUE: knowhowJobQueue.jobQueueName,
        KNOWHOW_JOB_DEFINITION: knowhowJobDefinition.jobDefinitionArn,
      },
    });

    // ====================
    // IAM permissions for Lambda
    // ====================
    knowhowBatchTriggerLambda.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents",
        "batch:SubmitJob",
        "iam:PassRole",
      ],
      resources: [
        "arn:aws:logs:*:*:*",
        knowhowJobQueue.jobQueueArn,
        `arn:aws:batch:${this.region}:${this.account}:job-definition/${knowhowJobDefinition.jobDefinitionName}:*`,
        batchExecutionRole.roleArn,
      ],
    }));

    // ====================
    // EventBridge Rule to trigger the Lambda
    // ====================
    if (props.envName === "prod") {
      const knowhowLambdaEventRule = new events.Rule(this, "KnowhowBatchTriggerRule", {
        schedule: events.Schedule.cron({
          minute: "0",
          hour: "15",     // JST 0:00 → UTC 15:00
          weekDay: "2-6", // 火曜〜土曜のJST 0:00
        }),
        description: "Knowhow batch lambda trigger runs at 0:00, Tuesday to Saturday",
      });
      knowhowLambdaEventRule.addTarget(new targets.LambdaFunction(knowhowBatchTriggerLambda));
    }

    // ====================
    // ECS
    // ====================

    const ecsCluster = new EcsConstruct(this, "EcsCluster", {
      vpc: vpc,
      clusterName: `${props.envName}-toyota-kt`,
    });

    const demoApiService = this.createApiService("DemoApiService", {
      family: `${props.envName}-toyota-kt-api`,
      dockerfile: "Dockerfile.api",
      ecsCluster: ecsCluster,
      envName: props.envName,
      apiParams: props.params.demoApi,
      sessionDataBucket: sessionDataBucket,
      documentBucket: documentBucket,
      knowhowBucket: knowhowBucket,
      batchJobQueue: jobQueue,
      batchJobDefinition: jobDefinition,
      usersTable: usersTable,
      azureOpenAiKey: azureOpenAiKey,
      azureTtsKey: azureTtsKey,
      dns: dns,
    });
    sessionDataBucket.grantReadWrite(demoApiService.service.taskDefinition.taskRole);
    documentBucket.grantReadWrite(demoApiService.service.taskDefinition.taskRole);
    knowhowBucket.grantReadWrite(demoApiService.service.taskDefinition.taskRole);

    usersTable.grant(demoApiService.service.taskDefinition.taskRole, "dynamodb:GetItem");
    knowhowCachesTable.grant(batchExecutionRole, "dynamodb:GetItem", "dynamodb:PutItem");

    sessionDataBucket.addToResourcePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        principals: [batchExecutionRole],
        actions: ["s3:ListBucket", "s3:GetObject", "s3:PutObject"],
        resources: [
          sessionDataBucket.bucketArn,
          `${sessionDataBucket.bucketArn}/*`,
        ],
      })
    );

    demoApiService.service.taskDefinition.taskRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ["batch:SubmitJob", "iam:PassRole"],
        resources: [
          jobQueue.jobQueueArn,
          `arn:aws:batch:${this.region}:${this.account}:job-definition/${jobDefinition.jobDefinitionName}*`,
          batchExecutionRole.roleArn,
        ],
      }),
    );

    demoApiService.service.taskDefinition.taskRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:us-east-1:${props.env?.account}:inference-profile/us.anthropic.claude-3-7-sonnet-20250219-v1:0`,
          "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
          "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
          "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-3-7-sonnet-20250219-v1:0",
        ],
      }),
    );

    const allowIpListForApi = props.params.demoApi.allowedCiders.concat(vpcCider);
    const waf = new WafConstruct(this, "ApiWaf", {
      scope: WafScope.REGIONAL,
      allowIpList: allowIpListForApi,
    });
    waf.associateResource(demoApiService.service.loadBalancer.loadBalancerArn);


    const v2Resource = new Construct(this, "V2");
    createRefactoredResources({
      scope: v2Resource,
      vpc,
      dns,
      defaultRemovalPolicy,
      envName: props.envName,
      azureOpenaiConfig: {
        apiKeySecretName: azureOpenAiKey.secretName,
        apiVersion: props.params.demoApi.openaiApiVersion,
        endpoint: props.params.demoApi.azureOpenAiEndpoint,
        modelGpt41: props.params.demoApi.openaiModelGpt41,
        modelGpt4o: props.params.demoApi.openaiModelGpt4o,
        modelGpt4oMini: props.params.demoApi.openaiModelGpt4oMini,
      },
      apiSettings: {
        allowedCiders: props.params.demoApi.allowedCiders,
        domainName: "v2-" + props.params.demoApi.domainName,
        taskCount: props.params.demoApi.count,
      },
      azureSpeechConfig: {
        apikeySecretName: azureTtsKey.secretName,
        azureSpeechRegion: "japaneast",
      },
      destroyAllResourcesOnRemove: props.params.destroyAllResourcesOnRemove,
    });

    // ====================
    // CICD
    // ====================
    const oidcProvider = props.params.oidcProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
        this,
        "oidcProvider",
        props.params.oidcProviderArn,
      )
      : undefined;

    new CicdConstruct(this, "Cicd", {
      branch: "main",
      infra: {
        repositoryName: String(
          execSync("basename -s .git `git config --get remote.origin.url`"),
        ).replace(/\n+$/g, ""),
        repositoryOwner: "PKSHATechnology",
        oidcProvider,
      },
      env: props.envName,
      gitSubmodules: true,
    });
  }

  private createApiService = (
    id: string,
    props: {
      family: string;
      dockerfile: string;
      ecsCluster: EcsConstruct;
      envName: string;
      apiParams: StackParams["demoApi"];
      sessionDataBucket: s3.Bucket;
      documentBucket: s3.Bucket;
      knowhowBucket: s3.Bucket;
      batchJobQueue: batch.IJobQueue;
      batchJobDefinition: batch.IJobDefinition;
      usersTable: dynamodb.Table;
      dns: IHostedZone;
      azureOpenAiKey: secretsmanager.ISecret;
      azureTtsKey: secretsmanager.ISecret;
    },
  ) => {
    const environmentVars: { [key: string]: string } = {
      SESSION_BUCKET: props.sessionDataBucket.bucketName,
      DOCUMENT_BUCKET: props.documentBucket.bucketName,
      KNOWHOW_BUCKET: props.knowhowBucket.bucketName,
      BATCH_QUEUE_NAME: props.batchJobQueue.jobQueueName,
      BATCH_JOB_DEFINITION: props.batchJobDefinition.jobDefinitionName,
      USERS_TABLE: props.usersTable.tableName,
      AZURE_OPENAI_ENDPOINT: props.apiParams.azureOpenAiEndpoint,
      AZURE_OPENAI_API_VERSION: props.apiParams.openaiApiVersion,
      AZURE_OPENAI_MODEL_GPT4O: props.apiParams.openaiModelGpt4o,
      AZURE_OPENAI_MODEL_GPT4O_MINI: props.apiParams.openaiModelGpt4oMini,
      AZURE_OPENAI_MODEL_GPT41: props.apiParams.openaiModelGpt41,
      AWS_CLAUDE_MODEL_SONNET: props.apiParams.awsClaudeModelSonnet,
    };
    const isCi = process.env.CI !== undefined;
    const dockerCacheConfig: Partial<DockerImageAssetOptions> = isCi
      ? {
        cacheFrom: [{ type: "gha" }],
        cacheTo: { type: "gha", params: { mode: "max" } },
        outputs: ["type=docker"],
      }
      : {};

    return new ServiceConstruct(this, id, {
      deployCheckProviderServiceToken: props.ecsCluster.deployCheckProvider.serviceToken,
      family: props.family,
      type: "fargate",
      cluster: props.ecsCluster.cluster,
      codeDirectory: `${__dirname}/../../app`,
      dockerConfig: {
        file: props.dockerfile,
        buildArgs: {
          ENABLE_SETTINGS: props.apiParams.enableSettingsDialog ? "true" : "",
        },
        ...dockerCacheConfig,
      },
      memory: props.apiParams.memory ?? 2048,
      cpu: props.apiParams.cpu ?? 1024,
      count: props.apiParams.count,
      fastDeploy: true,
      port: 8000,
      environment: environmentVars,
      secrets: {
        AZURE_OPENAI_API_KEY: ecs.Secret.fromSecretsManager(props.azureOpenAiKey),
        AZURE_TTS_KEY: ecs.Secret.fromSecretsManager(props.azureTtsKey),
      },
      healthCheckPath: props.apiParams.healthCheckPath,
      healthCheckGracePeriod: cdk.Duration.minutes(5),
      albAllowedPublicCidrs: props.apiParams.allowedCiders,
      domainName: props.apiParams.domainName,
      domainZone: props.dns,
    });
  };

}
