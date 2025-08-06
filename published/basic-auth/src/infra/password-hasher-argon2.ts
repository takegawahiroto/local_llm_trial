import type { PasswordHasher } from "../types.js";

/** Argon2を使用したパスワードハッシュ化実装 */
export const argon2PasswordHasher: PasswordHasher = {
  hashPassword: async (password: string) => {
    const argon2 = await import("argon2");
    const hashedPassword = await argon2.hash(password);
    return { hashedPassword, salt: "" };
  },

  verify: async (hashedPassword: string, _salt: string, password: string) => {
    const argon2 = await import("argon2");
    return await argon2.verify(hashedPassword, password);
  },
};
