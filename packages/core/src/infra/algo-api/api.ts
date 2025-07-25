import { type AlgoApiClient, algoRcpEndpoint } from "../../ports/algo-api.js";

export const createAlgoApiClient = (endpoint: string): AlgoApiClient => {
  return algoRcpEndpoint.toApiClient({
    endpoint,
  });
};
