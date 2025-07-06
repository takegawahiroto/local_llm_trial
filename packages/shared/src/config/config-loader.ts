import type { z } from "zod";

export type ConfigSource =
  | { type: "env"; envName: string }
  | { type: "ssm"; ssmParameterName: string; ssmEndpoint?: string };

export const loadConfig = async <T extends z.AnyZodObject>(
  configSchema: T,
  source: ConfigSource,
): Promise<z.infer<T>> => {
  if (source.type === "env") {
    const configStr = process.env[source.envName];
    if (!configStr) {
      throw new Error(`Environment variable API_CONFIG is not set`);
    }
    return configSchema.parse(JSON.parse(configStr));
  }

  const { SSMClient, GetParameterCommand } = await import("@aws-sdk/client-ssm");
  const ssmParameterName = source.ssmParameterName;
  const ssmClient = new SSMClient({ endpoint: source.ssmEndpoint });
  const command = new GetParameterCommand({
    Name: ssmParameterName,
    WithDecryption: true,
  });
  const response = await ssmClient.send(command);
  if (!response.Parameter?.Value) {
    throw new Error(`Parameter ${ssmParameterName} not found or empty`);
  }
  const config = JSON.parse(response.Parameter?.Value);
  return configSchema.parse(config);
};
