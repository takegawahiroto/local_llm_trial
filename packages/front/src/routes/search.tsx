import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { type SearchResult, searchApi, userApi } from "../api-client.js";
import { Header } from "../components/Header.js";

export const Route = createFileRoute("/search")({
  component: SearchPage,
  loader: () => userApi.getUser(),
});

function SearchPage() {
  const user = Route.useLoaderData();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(10);
  const [results, setResults] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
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

  return (
    <div className="min-h-screen bg-gray-50">
      <Header user={user} />

      <main className="max-w-4xl mx-auto py-8 px-4">
        {/* Search Section */}
        <div className="bg-white shadow-sm rounded-lg p-6">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">検索</h2>

          <form onSubmit={handleSearch} className="space-y-4">
            <div>
              <label htmlFor="query" className="block text-sm font-medium text-gray-700 mb-2">
                検索クエリ
              </label>
              <input
                id="query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="検索したいキーワードを入力"
              />
            </div>

            <div className="flex items-center space-x-4">
              <div>
                <label htmlFor="limit" className="block text-sm font-medium text-gray-700 mb-1">
                  件数
                </label>
                <select
                  id="limit"
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  className="px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value={5}>5件</option>
                  <option value={10}>10件</option>
                  <option value={20}>20件</option>
                  <option value={50}>50件</option>
                </select>
              </div>

              <div className="flex-1 flex justify-end">
                <button
                  type="submit"
                  disabled={loading || !query.trim()}
                  className="px-6 py-2 bg-blue-600 text-white font-medium rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? "検索中..." : "検索"}
                </button>
              </div>
            </div>
          </form>

          {error && (
            <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-md">
              <p className="text-red-800">{error}</p>
            </div>
          )}

          {results && (
            <div className="mt-6">
              <h3 className="text-lg font-medium text-gray-900 mb-4">
                検索結果 ({results.items.length}件)
              </h3>
              <div className="space-y-4">
                {results.items.map((item) => (
                  <div key={item.id} className="border border-gray-200 rounded-lg p-4">
                    <h4 className="font-medium text-gray-900 mb-2">{item.title}</h4>
                    <p className="text-gray-600 text-sm mb-2">{item.content}</p>
                    <div className="flex justify-between items-center text-xs text-gray-500">
                      <span>ID: {item.id}</span>
                      <span>スコア: {item.score.toFixed(3)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
