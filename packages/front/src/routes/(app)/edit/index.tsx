import { createFileRoute } from "@tanstack/react-router";
import { type UserInput, userApi } from "@/api-client";
import { EditUserForm } from "./-components/EditUserForm.js";

export const Route = createFileRoute("/(app)/edit/")({
  component: EditPage,
  loader: async () => userApi.getUser(),
});

function EditPage() {
  const user = Route.useLoaderData();
  const natigate = Route.useNavigate();

  const onUpdateUser = async (newUser: UserInput) => {
    await userApi.updateUser(newUser);
    natigate({ to: "/" });
  };

  return (
    <>
      <h1 className="text-2xl font-bold text-gray-900 mb-8">ユーザー情報編集</h1>
      <EditUserForm user={user} onUserUpdate={onUpdateUser} />
    </>
  );
}
