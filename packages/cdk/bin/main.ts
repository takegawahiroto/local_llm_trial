#!/usr/bin/env node
import 'source-map-support/register';
import { App, Tags } from 'aws-cdk-lib';
import { type EnvParameters, envParameters } from '../lib/env.js';
import { InfraStack } from "../lib/infra-stack.js";

const app = new App();

/**
 * システム名は小文字で可能な限り短い名前とする(統一監視ダッシュボード側では小文字の方が扱いやすいため)
 * CDK ConstructのIDとして使用する場合はPascalCaseの方が都合が良いため、後で変換する
 */
const systemName = 'solution-template';

let envName = "";
let params: EnvParameters | undefined;

if (app.node.tryGetContext('env')) {
  envName = app.node.tryGetContext('env');
  params = envParameters[envName as keyof typeof envParameters];
}

if (!params) {
  throw new Error(`Invalid Environment: ${envName}`);
}

const envPascal = envName.charAt(0).toUpperCase() + envName.slice(1);
const systemNamePascal =
  systemName.charAt(0).toUpperCase() + systemName.slice(1);
const stackName = `${envPascal}${systemNamePascal}`;

const stack = new InfraStack(app, stackName, {
  env: { account: params.account, region: 'ap-northeast-1' },
  systemName: systemName,
  envName: envName,
  params: params.stackParams,
});

Tags.of(app).add('CDK', 'True');
Tags.of(stack).add('SystemName', systemName);
