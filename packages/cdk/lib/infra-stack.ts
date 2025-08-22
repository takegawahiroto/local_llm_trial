import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";

import type { StackParams } from "./env.js";

interface InfraStackProps extends cdk.StackProps {
  systemName: string;
  envName: string;
  params: StackParams;
}

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: InfraStackProps) {
    super(scope, id, props);

    const defaultRemovalPolicy = props.params.destroyAllResourcesOnRemove
      ? cdk.RemovalPolicy.DESTROY
      : cdk.RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE;

    // TODO: ほぼ必須のやつを実装 + いくつかサンプルで別ファイルに
    // CICD, HostedZone, VPC
    // Docker buildのビルドはサンプル入れる
  };

}
