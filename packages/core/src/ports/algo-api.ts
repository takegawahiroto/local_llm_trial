import { execSync } from "node:child_process";
import { join } from "node:path";

import { createRpcEndpoint } from "@pkshatechnology/ags-swe-zod-typed-api";
import { z } from "zod";

/** アルゴリズムAPIのRPCエンドポイント定義 */
export const algoRcpEndpoint = createRpcEndpoint({
  search: {
    input: z.object({
      query: z.string(),
      limit: z.number().optional().default(10),
      offset: z.number().optional().default(0),
    }),
    output: z.object({
      result: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          content: z.string(),
          score: z.number(),
        }),
      ),
    }),
  },
});

/** アルゴリズムAPIクライアントの型 */
export type AlgoApiClient = ReturnType<typeof algoRcpEndpoint.toApiClient>;

(() => {
  if ((import.meta as unknown as { main?: boolean }).main) {
    const projectRoot =
      process.env.PROJECT_ROOT || execSync("git rev-parse --show-toplevel").toString().trim();
    algoRcpEndpoint.generateFastApi(join(projectRoot, "packages", "python-api", "python_api"));
  }
})();
