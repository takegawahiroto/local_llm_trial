import { createFileRoute } from "@tanstack/react-router";
import { userApi } from "@/api-client";
import { QuickActions } from "./-components/QuickActions.js";
import { UserInfoCard } from "./-components/UserInfoCard.js";

export const Route = createFileRoute("/(app)/")({
  component: App,
  loader: () => userApi.getUser(),
});

function App() {
  const user = Route.useLoaderData();

  return (
    <>
      <UserInfoCard user={user} />
      <QuickActions />
    </>
  );
}
