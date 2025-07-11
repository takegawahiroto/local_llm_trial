import { UpdateAnalysisResultInputSchema, UpdateChatSessionStatusInputSchema } from "@repo/core";
import { createApp } from "@repo/shared/typed-api";
import { z } from "zod";

export const internalApp = createApp({
  updateDocumentStatus: {
    input: UpdateAnalysisResultInputSchema,
    output: z.object({
      status: z.enum(["ok", "error"]),
      message: z.string().optional(),
    }),
  },
  updateSessionStatus: {
    input: UpdateChatSessionStatusInputSchema,
    output: z.object({
      status: z.enum(["ok", "error"]),
      message: z.string().optional(),
    }),
  },
});

if ((import.meta as unknown as { main: boolean }).main === true) {
  const { join } = await import("node:path");
  internalApp.generatePythonClient({
    outputPath: join(
      import.meta.dirname,
      "..",
      "..",
      "python-api",
      "api_algo",
      "internal_api_client.py",
    ),
  });

  internalApp.generatePythonClient({
    outputPath: join(
      import.meta.dirname,
      "..",
      "..",
      "document-parser",
      "document_parser",
      "internal_api_client.py",
    ),
  });
}
