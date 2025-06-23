import type { PasswordPolicy } from "../domain/model.js";

export const minimum8CharsPasswordPolicy: PasswordPolicy = {
  verify: async (password: string) => password.length >= 8,
  description: "パスワードは8文字以上である必要があります",
};
