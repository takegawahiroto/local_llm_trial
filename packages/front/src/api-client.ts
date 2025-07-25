import type { HonoApp } from "@repo/api";
import { hc, type InferRequestType, type InferResponseType } from "hono/client";

const apiClient = hc<HonoApp>(window.location.origin, {
  init: {
    credentials: "same-origin",
  },
});

export type User = NonNullable<InferResponseType<typeof apiClient.api.user.$get>>;
export type UserInput = InferRequestType<typeof apiClient.api.user.$post>["json"];

export type SearchInput = InferRequestType<typeof apiClient.api.search.$post>["json"];
export type SearchResult = NonNullable<InferResponseType<typeof apiClient.api.search.$post>>;

export const userApi = {
  getUser: async () => {
    const res = await apiClient.api.user.$get();
    if (!res.ok) {
      throw new Error("Failed to fetch user data");
    }
    return await res.json();
  },
  updateUser: async (user: UserInput) => {
    const res = await apiClient.api.user.$post({ json: user });
    if (!res.ok) {
      throw new Error("Failed to update user data");
    }
  },
};

export const searchApi = {
  search: async (input: SearchInput) => {
    const res = await apiClient.api.search.$post({ json: input });
    if (!res.ok) {
      throw new Error("Failed to search");
    }
    return await res.json();
  },
};
