import { describe, expect, test, vi } from "vitest";
import { createMockAlgoApiClient } from "../infra/algo-api/mock.js";
import { type SearchInput, search } from "./search.js";

describe("Search.UseCase", () => {
  describe("search", () => {
    const mockAlgoApiClient = createMockAlgoApiClient();

    test("正常な検索クエリで検索結果を返す", async () => {
      // Arrange
      const input: SearchInput = {
        query: "test query",
        limit: 5,
        offset: 0,
      };

      // Act
      const result = await search({
        input,
        algoApiClient: mockAlgoApiClient,
      });

      // Assert
      expect(result).toEqual({
        items: expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(String),
            title: expect.any(String),
            content: expect.any(String),
            score: expect.any(Number),
          }),
        ]),
        totalCount: expect.any(Number),
      });
      expect(result.items).toHaveLength(5); // limitに対応
    });

    test("空のクエリで検索実行時にバリデーションエラーが発生する", async () => {
      // Arrange
      const input: SearchInput = {
        query: "",
        limit: 10,
      };

      // Act & Assert
      await expect(
        search({
          input,
          algoApiClient: mockAlgoApiClient,
        }),
      ).rejects.toThrow("Search query cannot be empty");
    });

    test("limitが範囲外の場合にバリデーションエラーが発生する", async () => {
      // Arrange
      const input: SearchInput = {
        query: "test",
        limit: 101, // 最大値超過
      };

      // Act & Assert
      await expect(
        search({
          input,
          algoApiClient: mockAlgoApiClient,
        }),
      ).rejects.toThrow("Number must be less than or equal to 100");
    });

    test("algo-api呼び出しでエラーが発生した場合にSearchExecutionErrorをスローする", async () => {
      // Arrange
      const input: SearchInput = {
        query: "test query",
      };

      vi.spyOn(mockAlgoApiClient, "request").mockRejectedValue(new Error("API Error"));

      // Act & Assert
      await expect(
        search({
          input,
          algoApiClient: mockAlgoApiClient,
        }),
      ).rejects.toThrow("API Error");
    });

    test("デフォルト値が正しく適用される", async () => {
      // Arrange
      const input: SearchInput = {
        query: "test query",
        // limit, offsetを指定しない（デフォルト値使用）
      };

      const mockRequest = vi.spyOn(mockAlgoApiClient, "request").mockResolvedValue({
        result: [],
      });

      // Act
      await search({
        input,
        algoApiClient: mockAlgoApiClient,
      });

      // Assert
      expect(mockRequest).toHaveBeenCalledWith("search", {
        query: "test query",
        limit: 10, // デフォルト値
        offset: 0, // デフォルト値
      });
    });
  });
});
