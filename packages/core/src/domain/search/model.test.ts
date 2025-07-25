import { describe, expect, test } from "vitest";
import { SearchResult, type SearchResultInput } from "./model.js";

describe("Search.Domain", () => {
  describe("SearchResult", () => {
    describe("fromObject", () => {
      test("正常な値でSearchResultオブジェクトを作成する", () => {
        // Arrange
        const input: SearchResultInput = {
          items: [
            {
              id: "1",
              title: "Test Title",
              content: "Test Content",
              score: 0.9,
            },
          ],
          totalCount: 1,
        };

        // Act
        const result = SearchResult.fromObject(input);

        // Assert
        expect(result).toEqual({
          items: [
            {
              id: "1",
              title: "Test Title",
              content: "Test Content",
              score: 0.9,
            },
          ],
          totalCount: 1,
        });
      });

      test("空のアイテム配列で正常に作成される", () => {
        // Arrange
        const input: SearchResultInput = {
          items: [],
        };

        // Act
        const result = SearchResult.fromObject(input);

        // Assert
        expect(result).toEqual({
          items: [],
          totalCount: 0, // デフォルト値
        });
      });

      test("不正なスキーマでエラーをスローする", () => {
        // Arrange
        const input = {
          items: [
            {
              id: "1",
              title: "Test Title",
              // contentが欠けている
              score: "invalid", // 数値以外
            },
          ],
          // biome-ignore lint/suspicious/noExplicitAny: 不正なスキーマをテストするため
        } as any;

        // Act & Assert
        expect(() => SearchResult.fromObject(input)).toThrow("Invalid search result");
      });
    });
  });
});
