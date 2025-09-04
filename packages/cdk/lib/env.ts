export interface StackParams {
  vpc: {
    maxAzs: number;
    natGateways: number;
    cidrBlock?: string;
  };
  dns: {
    zoneName: string;
  };
  createOidcProvider?: boolean;
  destroyAllResourcesOnRemove?: boolean;
  oidcProviderArn?: string;
}

export interface EnvParameters {
  account: string;
  stackParams: StackParams;
}

/**
 * 社内確認やデプロイ前に確認する環境
 * mainブランチに紐づける, mainからprodへは自動的にPRが発行される
 */
const devParams: EnvParameters = {
  account: "TODO",
  stackParams: {
    vpc: {
      maxAzs: 3,
      natGateways: 1,
    },
    dns: {
      zoneName: "TODO",
    },
    destroyAllResourcesOnRemove: true,
    createOidcProvider: false, // 専用のアカウントを使う場合はtrueにする
  },
};

/**
 * クライアント提供環境
 * prodブランチに紐づける
 */
const prodParams: EnvParameters = {
  account: "TODO",
  stackParams: {
    vpc: {
      maxAzs: 2,
      natGateways: 2,
    },
    dns: {
      zoneName: "TODO",
    },
  },
};

export const envParameters = {
  dev: devParams,
  prod: prodParams,
};
