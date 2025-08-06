import { z } from "zod";

/** 検索結果アイテムのZodスキーマ */
export const searchResultItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  score: z.number(),
});

/** 検索結果アイテムの型 */
export type SearchResultItem = Readonly<z.infer<typeof searchResultItemSchema>>;
/** 検索結果アイテムの入力型 */
export type SearchResultItemInput = z.input<typeof searchResultItemSchema>;

/** 検索結果のZodスキーマ */
export const searchResultSchema = z.object({
  items: z.array(searchResultItemSchema),
  totalCount: z.number().default(0),
});

/** 検索結果の型 */
export type SearchResult = Readonly<z.infer<typeof searchResultSchema>>;
/** 検索結果の入力型 */
export type SearchResultInput = z.input<typeof searchResultSchema>;

/** 検索結果のファクトリー関数集 */
export const SearchResult = {
  fromObject: (input: SearchResultInput): SearchResult => {
    const validation = searchResultSchema.safeParse(input);
    if (!validation.success) {
      throw new Error(`Invalid search result: ${validation.error.message}`);
    }
    return validation.data;
  },
};
