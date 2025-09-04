import { execSync } from "node:child_process";

import * as cdk from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";

import type { StackParams } from "./env.js";
import { CicdConstruct } from "@ags-swe/shared-cdk/cicd/index";

interface MainStackProps extends cdk.StackProps {
  systemName: string;
  envName: string;
  params: StackParams;
}

export class MainStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MainStackProps) {
    super(scope, id, props);

    const defaultRemovalPolicy = props.params.destroyAllResourcesOnRemove
      ? cdk.RemovalPolicy.DESTROY
      : cdk.RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE;

    const cicd = this.setupCicd(props);
  };

  private setupCicd(props: Pick<MainStackProps, "params" | "envName">) {

    const [org, repo] = String(
      execSync("basename -s .git `git config --get remote.origin.url`"),
    ).split("/")

    const cicd = new CicdConstruct(this, "Cicd", {
      env: props.envName,
      infra: {
        repositoryName: repo,
        repositoryOwner: org,
        oidcProvider:
          props.params.createOidcProvider === true
            ? undefined
            : iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
              this,
              "OIDCProvider",
              `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`,
            ),
      },
    });

    return cicd;
  }

}
