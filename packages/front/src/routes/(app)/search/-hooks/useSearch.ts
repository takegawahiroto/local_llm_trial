import { useState } from "react";
import { type SearchResult, searchApi } from "@/api-client";

export interface UseSearchReturn {
  query: string;
  setQuery: (value: string) => void;
  limit: number;
  setLimit: (value: number) => void;
  results: SearchResult | null;
  loading: boolean;
  error: string | null;
  handleSubmit: (e: React.FormEvent) => Promise<void>;
}

export function useSearch(initialLimit: number = 10): UseSearchReturn {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(initialLimit);
  const [results, setResults] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setError(null);
    try {
      const result = await searchApi.search({
        query: query.trim(),
        limit,
        offset: 0,
      });
      setResults(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "検索中にエラーが発生しました");
    } finally {
      setLoading(false);
    }
  };

  return { query, setQuery, limit, setLimit, results, loading, error, handleSubmit };
}
