import { createFileRoute } from "@tanstack/react-router";
import { userApi } from "@/api-client";
import { ErrorAlert } from "./-components/ErrorAlert.js";
import { SearchForm } from "./-components/SearchForm.js";
import { SearchResults } from "./-components/SearchResults.js";
import { useSearch } from "./-hooks/useSearch.js";

export const Route = createFileRoute("/(app)/search/")({
  component: SearchPage,
  loader: () => userApi.getUser(),
});

function SearchPage() {
  const { query, setQuery, limit, setLimit, results, loading, error, handleSubmit } = useSearch(10);

  return (
    <>
      <div className="bg-white shadow-sm rounded-lg p-6">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">検索</h2>

        <SearchForm
          query={query}
          onQueryChange={setQuery}
          limit={limit}
          onLimitChange={setLimit}
          loading={loading}
          onSubmit={handleSubmit}
        />

        {error && <ErrorAlert message={error} />}
        {results && <SearchResults results={results} />}
      </div>
    </>
  );
}
