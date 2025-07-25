export interface ApiParams {
  allowedCiders: string[];
  domainName: string;
  memory?: number;
  cpu?: number;
  count: number;
  azureOpenAiEndpoint: string;
  enableSettingsDialog: boolean;
  openaiApiVersion: string;
  openaiModelGpt4o: string;
  openaiModelGpt4oMini: string;
  openaiModelGpt41: string;
  awsClaudeModelSonnet: string;
  healthCheckPath: string;
  azureOpenaiApiKeySecretName: string;
  azureSpeachApiKeySecretName: string;
}

export interface StackParams {
  vpc: {
    maxAzs: number;
    natGateways: number;
    cidrBlock?: string;
  };
  demoApi: ApiParams;
  dns: {
    reuseHostedZone?: boolean;
    zoneName: string;
  };
  destroyAllResourcesOnRemove?: boolean;
  oidcProviderArn?: string;
}

export interface EnvParameters {
  account: string;
  stackParams: StackParams;
}

const devApiCommonParams: Omit<ApiParams, "domainName"> = {
  allowedCiders: [
    "203.114.27.230/32", // PKSHA VPN
    "210.172.0.33/32", // Xtone IP
  ],
  azureOpenAiEndpoint: "https://oai-dev-toyota-kt-japan-east-sys.openai.azure.com",
  count: 1,
  enableSettingsDialog: true,
  openaiApiVersion: "2024-10-21",
  openaiModelGpt4o: "gpt-4o-2024-11-20-standard",
  openaiModelGpt4oMini: "gpt-4o-mini-2024-07-18",
  openaiModelGpt41: "gpt-4.1-2025-04-14",
  awsClaudeModelSonnet: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
  healthCheckPath: "/health",
  azureOpenaiApiKeySecretName: "dev-ph2-azure-openai-api-key",
  azureSpeachApiKeySecretName: "dev-ph2-azure-speach-api-key",
};

/**
 * AE/SWEが適用にマージして確認する環境
 * devが先にあったので、アカウント毎に1つしか作れないものはdevと共用
 * sandboxブランチに紐づける, sandboxブランチはどこにもマージしない
 */
const sandboxParams: EnvParameters = {
  account: "730335519063",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 1,
      cidrBlock: "10.101.0.0/16",
    },
    demoApi: {
      domainName: "chat-sandbox.dev.toyota-kt-ui.com",
      ...devApiCommonParams,
    },
    dns: {
      zoneName: "dev.toyota-kt-ui.com",
      reuseHostedZone: true,
    },
    oidcProviderArn: "arn:aws:iam::730335519063:oidc-provider/token.actions.githubusercontent.com",
    destroyAllResourcesOnRemove: true,
  },
};

const sandbox2Params: EnvParameters = {
  account: "730335519063",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 1,
      cidrBlock: "10.102.0.0/16",
    },
    demoApi: {
      domainName: "chat-sandbox2.dev.toyota-kt-ui.com",
      ...devApiCommonParams,
    },
    dns: {
      zoneName: "dev.toyota-kt-ui.com",
      reuseHostedZone: true,
    },
    oidcProviderArn: "arn:aws:iam::730335519063:oidc-provider/token.actions.githubusercontent.com",
    destroyAllResourcesOnRemove: true,
  },
};

const sandbox3Params: EnvParameters = {
  account: "730335519063",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 1,
      cidrBlock: "10.103.0.0/16",
    },
    demoApi: {
      domainName: "chat-sandbox3.dev.toyota-kt-ui.com",
      ...devApiCommonParams,
    },
    dns: {
      zoneName: "dev.toyota-kt-ui.com",
      reuseHostedZone: true,
    },
    oidcProviderArn: "arn:aws:iam::730335519063:oidc-provider/token.actions.githubusercontent.com",
    destroyAllResourcesOnRemove: true,
  },
};

const sandboxFukudaParams: EnvParameters = {
  account: "730335519063",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 1,
      cidrBlock: "10.104.0.0/16",
    },
    demoApi: {
      domainName: "chat-sandbox4.dev.toyota-kt-ui.com",
      ...devApiCommonParams,
    },
    dns: {
      zoneName: "dev.toyota-kt-ui.com",
      reuseHostedZone: true,
    },
    oidcProviderArn: "arn:aws:iam::730335519063:oidc-provider/token.actions.githubusercontent.com",
    destroyAllResourcesOnRemove: true,
  },
};

/**
 * 社内確認やデプロイ前に確認する環境
 * mainブランチに紐づける, mainからprodへは自動的にPRが発行される
 */
const devParams: EnvParameters = {
  account: "730335519063",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 1,
    },
    demoApi: {
      domainName: "chat.dev.toyota-kt-ui.com",
      ...devApiCommonParams,
    },
    dns: {
      zoneName: "dev.toyota-kt-ui.com",
    },
    destroyAllResourcesOnRemove: true,
  },
};

const prodAllowerCiders = [
  "203.114.27.230/32", // PKSHA VPN
  "210.175.152.0/24", // 先方のオンプレプロキシ
  "210.211.50.0/25", // 先方のオンプレプロキシ
  "210.161.53.192/26", // 先方のオンプレプロキシ
];

/**
 * クライアント提供環境
 * prodブランチに紐づける
 */
const prodParams: EnvParameters = {
  account: "211125570638",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 2,
    },
    demoApi: {
      allowedCiders: prodAllowerCiders,
      domainName: "chat.prod.toyota-kt-ui.com",
      count: 3,
      enableSettingsDialog: false,
      openaiApiVersion: "2024-10-21",
      openaiModelGpt4o: "gpt-4o-2024-11-20-standard",
      openaiModelGpt4oMini: "gpt-4o-mini-2024-07-18",
      openaiModelGpt41: "gpt-4.1-2025-04-14",
      awsClaudeModelSonnet: "us.anthropic.claude-3-7-sonnet-20250219-v1:0",
      healthCheckPath: "/health",
      azureOpenAiEndpoint: "https://oai-prod-toyota-kt-japan-east-sys.openai.azure.com",
      azureOpenaiApiKeySecretName: "prod-ph2-azure-openai-api-key",
      azureSpeachApiKeySecretName: "prod-ph2-azure-speach-api-key",
    },
    dns: {
      zoneName: "prod.toyota-kt-ui.com",
    },
  },
};

export const envParameters = {
  sandbox: sandboxParams,
  sandbox2: sandbox2Params,
  sandbox3: sandbox3Params,
  sandbox4: sandboxFukudaParams,
  dev: devParams,
  prod: prodParams,
};
