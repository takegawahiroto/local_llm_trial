import { type AlgoApiClient, algoRcpEndpoint } from "../../ports/algo-api.js";

/**
 * モックのアルゴリズムAPIクライアントを作成します。
 *
 * @returns モックAPIクライアント
 */
export const createMockAlgoApiClient = (): AlgoApiClient => {
  return algoRcpEndpoint.toMockApiClient({
    search: async (input) => {
      // モックデータを生成
      return {
        result: Array.from({ length: input.limit || 10 }, (_, i) => ({
          id: `mock-id-${i + 1}`,
          title: `Mock Title ${i + 1}`,
          content: `This is a mock content for item ${i + 1}.`,
          score: Math.random() * 100,
        })),
      };
    },
  });
};
