import { z } from "zod";

export const configSchema = z.object({
  awsBedrock: z.object({
    region: z.string().min(1),
    modelIdSonnet: z.string().min(1),
  }),

  internalApiBaseUrl: z.string().url(),

  s3EndpointUrl: z.string().optional(),
});

if ((import.meta as unknown as { main: boolean }).main) {
  const { zodToPydanticSettings } = await import("@repo/shared")
  zodToPydanticSettings(configSchema, { outputFile: "./document_parser/settings.py", });
}
