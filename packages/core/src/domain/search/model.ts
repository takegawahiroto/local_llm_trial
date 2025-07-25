import { z } from "zod";

export const searchResultItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  score: z.number(),
});

export type SearchResultItem = Readonly<z.infer<typeof searchResultItemSchema>>;
export type SearchResultItemInput = z.input<typeof searchResultItemSchema>;

export const searchResultSchema = z.object({
  items: z.array(searchResultItemSchema),
  totalCount: z.number().default(0),
});

export type SearchResult = Readonly<z.infer<typeof searchResultSchema>>;
export type SearchResultInput = z.input<typeof searchResultSchema>;

export const SearchResult = {
  fromObject: (input: SearchResultInput): SearchResult => {
    const validation = searchResultSchema.safeParse(input);
    if (!validation.success) {
      throw new Error(`Invalid search result: ${validation.error.message}`);
    }
    return validation.data;
  },
};
