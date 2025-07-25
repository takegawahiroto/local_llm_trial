import { z } from "zod";

// 通常の環境変数として渡せる値のスキーマ
export const pythonApiEnvSchema = z.object({
  S3_ENDPOINT_URL: z.string().optional(),
});

// シークレットとして渡す必要がある値のスキーマ: CDKで設定する時に必要(サンプルでは　未使用です)
export const pythonApiSecretSchema = z.object({
  AZURE_OPENAI_API_KEY: z.string().min(1),
});

(async () => {
  if ((import.meta as unknown as { main: boolean }).main) {
    const { zodToPydanticSettings } = await import("@pkshatechnology/ags-swe-shared");

    // api
    await zodToPydanticSettings(pythonApiEnvSchema.merge(pythonApiSecretSchema), { outputFile: "./python_api/generated/settings.py", });
  }
})();
