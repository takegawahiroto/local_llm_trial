import { z } from "zod";
import {
  SearchExecutionError,
  SearchResult,
  SearchValidationError,
} from "../domain/search/index.js";
import type { AlgoApiClient } from "../ports/algo-api.js";

/**
 * 検索用入力データのzodスキーマ
 */
export const searchInputSchema = z.object({
  query: z.string().min(1, "Search query cannot be empty"),
  limit: z.number().min(1).max(100).optional().default(10),
  offset: z.number().min(0).optional().default(0),
});

/**
 * 検索用入力データ型
 */
export type SearchInput = z.input<typeof searchInputSchema>;

/**
 * 検索実行ユースケース
 */
export const search = async ({
  input,
  algoApiClient,
}: {
  input: SearchInput;
  algoApiClient: AlgoApiClient;
}): Promise<SearchResult> => {
  // 入力値のバリデーション
  const validation = searchInputSchema.safeParse(input);
  if (!validation.success) {
    throw new SearchValidationError(validation.error.message);
  }

  const validatedInput = validation.data;

  try {
    // algo-apiを呼び出し
    const apiResponse = await algoApiClient.request("search", {
      query: validatedInput.query,
      limit: validatedInput.limit,
      offset: validatedInput.offset,
    });

    // レスポンスをドメインモデルに変換
    return SearchResult.fromObject({
      items: apiResponse.result,
      totalCount: apiResponse.result.length,
    });
  } catch (error) {
    throw new SearchExecutionError(
      `Search execution failed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
};
