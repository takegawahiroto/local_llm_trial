import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { User } from "@/api-client";

export interface HeaderProps {
  user?: User | null;
}

export function Header({ user }: HeaderProps) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const navigate = useNavigate();

  const handleEditClick = () => {
    setIsDropdownOpen(false);
    navigate({ to: "/edit" });
  };

  const getUserAvatarSrc = (user: User | null) => {
    if (user?.icon) {
      return `data:image/png;base64,${user.icon}`;
    }
    return "";
  };

  const DefaultAvatar = () => (
    <div className="w-10 h-10 bg-gray-300 rounded-full flex items-center justify-center">
      <span className="text-gray-600 font-medium">
        {user?.name?.charAt(0)?.toUpperCase() || "U"}
      </span>
    </div>
  );

  return (
    <header className="bg-white shadow-sm border-b border-gray-200 px-4 py-3">
      <div className="flex justify-between items-center">
        <div className="flex items-center">
          <Link
            to="/"
            className="text-xl font-semibold text-gray-800 hover:text-gray-600 transition-colors"
          >
            Sample App
          </Link>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className="flex items-center space-x-2 p-2 rounded-lg hover:bg-gray-50 transition-colors"
          >
            {user?.icon ? (
              <img
                src={getUserAvatarSrc(user)}
                alt="User avatar"
                className="w-10 h-10 rounded-full object-cover"
              />
            ) : (
              <DefaultAvatar />
            )}
          </button>

          {isDropdownOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-white rounded-lg shadow-lg border border-gray-200 z-50">
              <div className="p-4 border-b border-gray-100">
                <div className="flex items-center space-x-3">
                  {user?.icon ? (
                    <img
                      src={getUserAvatarSrc(user)}
                      alt="User avatar"
                      className="w-12 h-12 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-12 h-12 bg-gray-300 rounded-full flex items-center justify-center">
                      <span className="text-gray-600 font-medium text-lg">
                        {user?.name?.charAt(0)?.toUpperCase() || "U"}
                      </span>
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {user?.name || "Unknown User"}
                    </p>
                    <p className="text-xs text-gray-500">{user?.department || "No Department"}</p>
                  </div>
                </div>
              </div>

              <div className="p-2">
                <button
                  type="button"
                  onClick={handleEditClick}
                  className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-md transition-colors"
                >
                  編集
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
