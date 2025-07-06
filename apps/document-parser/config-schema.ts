import { z } from "zod";

export const configSchema = z.object({
  awsBedrock: z.object({
    region: z.string().min(1),
    modelIdSonnet: z.string().min(1),
  }),

  internalApiBaseUrl: z.string().url(),

  args: z.object({
    pdfS3Path: z.string().min(1),
    outputS3Path: z.string().min(1),
    documentId: z.string().min(1),
  }),

  s3EndpointUrl: z.string().optional(),
});
