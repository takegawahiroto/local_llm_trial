import type { PasswordPolicy } from "../types.js";

/** 最小8文字のパスワードポリシー実装 */
export const minimum8CharsPasswordPolicy: PasswordPolicy = {
  verify: async (password: string) => password.length >= 8,
  description: "パスワードは8文字以上である必要があります",
};
