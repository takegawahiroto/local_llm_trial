import { apiClient } from "@/api-client";
import { useState } from "react";

export const useUserProfile = () => {
  const [state, setState] = useState<{
    isRegistering: boolean,
    registrationError?: string,
    isLoading: boolean,
    userProfile?: {
      name: string;
      department: string;
    }
    fetchingError?: string;
  }>({ isRegistering: false, isLoading: false });

  const fetchUserProfile = async () => {
    try {
      setState((prev) => ({ ...prev, isLoading: true }));
      console.log("Fetching user profile...");
      const res = await apiClient.api.user.$get();
      if (!res.ok) {
        throw new Error("ユーザープロフィールの取得に失敗しました。");
      }
      const data = await res.json();
      setState((prev) => ({
        ...prev,
        isLoading: false,
        userProfile: {
          name: data.name || "",
          department: data.department || "",
        },
      }));
      console.log("User profile fetched successfully:", data);
    } catch (error) {
      setState({ isRegistering: false, isLoading: false, fetchingError: "ユーザープロフィールの取得に失敗しました。" });
    }
  }

  const registerUser = async (department: string, name: string) => {
    setState({ isRegistering: true, isLoading: false });
    try {
      await apiClient.api.user.register.$post({
        json: {
          department: department,
          name: name,
        }
      });
      await fetchUserProfile(); // 登録後にユーザープロフィールを再取得
      setState((prev) => ({ ...prev, isRegistering: false }));
    } catch (error) {
      setState({ isRegistering: false, isLoading: false, registrationError: "登録に失敗しました。" });
    }
  };

  return { registerUser, fetchUserProfile, ...state };
}
