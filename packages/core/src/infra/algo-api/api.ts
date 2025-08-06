import { type AlgoApiClient, algoRcpEndpoint } from "../../ports/algo-api.js";

/**
 * アルゴリズムAPIクライアントを作成します。
 *
 * @param endpoint - APIのエンドポイントURL
 * @returns アルゴリズムAPIクライアント
 */
export const createAlgoApiClient = (endpoint: string): AlgoApiClient => {
  return algoRcpEndpoint.toApiClient({
    endpoint,
  });
};
