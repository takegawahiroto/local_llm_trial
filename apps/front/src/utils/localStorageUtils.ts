export interface UserInfo {
  id: string;
  department: string;
  name: string;
}

export const fetchUserInfo = (): UserInfo | null => {
  const storedUserInfo = localStorage.getItem("userInfo");
  const info = storedUserInfo ? JSON.parse(storedUserInfo) : null;
  if (info && import.meta.env.VITE_TEST_USER_ID) {
    info.id = import.meta.env.VITE_TEST_USER_ID;
  }
  return info;
};

export const saveUserInfo = (userInfo: UserInfo): void => {
  localStorage.setItem("userInfo", JSON.stringify(userInfo));
};
