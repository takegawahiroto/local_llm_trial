import { UpdateAnalysisResultInputSchema, UpdateChatSessionStatusInputSchema } from "@repo/core";
import { createApp } from "@repo/typed-api";
import { z } from "zod";

export const internalApp = createApp({
  updateDocumentStatus: {
    input: UpdateAnalysisResultInputSchema,
    output: z.void(),
  },
  updateSessionStatus: {
    input: UpdateChatSessionStatusInputSchema,
    output: z.void(),
  },
});
