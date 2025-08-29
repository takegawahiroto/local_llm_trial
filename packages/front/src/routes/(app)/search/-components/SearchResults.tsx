import type { SearchResult } from "@/api-client";

export interface SearchResultsProps {
  results: SearchResult;
}

export function SearchResults({ results }: SearchResultsProps) {
  return (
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
  );
}
