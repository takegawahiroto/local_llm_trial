import { useMemo } from "react";
import type { User } from "@/api-client";

export interface UserInfoCardProps {
  user: User | null | undefined;
}

export function UserInfoCard({ user }: UserInfoCardProps) {
  const hasValidIcon = useMemo(() => {
    const isValidBase64 = (str: string | undefined | null): boolean => {
      if (!str) return false;
      const base64Regex = /^[A-Za-z0-9+/]+={0,2}$/;
      return base64Regex.test(str);
    };

    return user && isValidBase64(user.icon);
  }, [user]);

  return (
    <div className="bg-white shadow-sm rounded-lg p-6">
      <h2 className="text-2xl font-bold text-gray-900 mb-6">ユーザー情報</h2>

      {!user ? null : (
        <div className="space-y-4">
          <div className="flex items-center space-x-4">
            {hasValidIcon ? (
              <img
                src={`data:image/png;base64,${user.icon}`}
                alt="User avatar"
                className="w-16 h-16 rounded-full object-cover"
              />
            ) : (
              <div className="w-16 h-16 bg-gray-300 rounded-full flex items-center justify-center">
                <span className="text-gray-600 font-medium text-xl">
                  {user.name?.charAt(0)?.toUpperCase() || "U"}
                </span>
              </div>
            )}
            <div>
              <h3 className="text-lg font-medium text-gray-900">{user.name || "Unknown User"}</h3>
              <p className="text-sm text-gray-500">{user.department || "No Department"}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
            <div className="bg-gray-50 p-4 rounded-lg">
              <h4 className="text-sm font-medium text-gray-700 mb-2">ユーザーID</h4>
              <p className="text-sm text-gray-900">{user.id}</p>
            </div>
            <div className="bg-gray-50 p-4 rounded-lg">
              <h4 className="text-sm font-medium text-gray-700 mb-2">役割</h4>
              <p className="text-sm text-gray-900">{user.roles?.join(", ") || "default"}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
