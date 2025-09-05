import { createFileRoute, Outlet } from "@tanstack/react-router";
import { userApi } from "@/api-client";
import { Header } from "@/components/Header";

export const Route = createFileRoute("/(app)")({
  component: RouteComponent,
  loader: () => userApi.getUser(),
});

function RouteComponent() {
  const user = Route.useLoaderData();

  return (
    <div className="min-h-screen bg-gray-50">
      <Header user={user} />
      <main className="mx-auto py-8 px-4 max-w-4xl">
        <Outlet />
      </main>
    </div>
  );
}
