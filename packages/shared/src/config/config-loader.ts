import type { z } from "zod";

export type ConfigSource =
  | { type: "env"; envName: string }
  | { type: "ssm"; ssmParameterName: string; ssmEndpoint?: string };

export const loadConfig = async <T extends z.AnyZodObject>(
  configSchema: T,
  source: ConfigSource,
  override?: (config: Partial<z.infer<T>>) => Partial<z.infer<T>>,
): Promise<z.infer<T>> => {
  let rawConfig: unknown;
  if (source.type === "env") {
    const configStr = process.env[source.envName];
    if (!configStr) {
      throw new Error(`Environment variable API_CONFIG is not set`);
    }
    rawConfig = JSON.parse(configStr);
  } else {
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
    rawConfig = JSON.parse(response.Parameter?.Value);
  }
  if (override) {
    rawConfig = override(rawConfig as Partial<z.infer<T>>);
  }
  return configSchema.parse(rawConfig);
};
