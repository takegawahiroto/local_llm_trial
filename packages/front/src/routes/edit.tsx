import { createFileRoute } from "@tanstack/react-router";
import { type UserInput, userApi } from "@/api-client";
import { EditUserForm } from "../components/EditUserForm.js";
import { Header } from "../components/Header.js";

export const Route = createFileRoute("/edit")({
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
    <div className="min-h-screen bg-gray-50">
      <Header user={user} />

      <main className="max-w-2xl mx-auto py-8 px-4">
        <h1 className="text-2xl font-bold text-gray-900 mb-8">ユーザー情報編集</h1>
        <EditUserForm user={user} onUserUpdate={onUpdateUser} />
      </main>
    </div>
  );
}
