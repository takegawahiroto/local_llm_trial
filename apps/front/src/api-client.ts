import createClient from "openapi-fetch";
import type { paths } from "./api-schema.js";

export const apiClient = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: (input, init = {}) => fetch(input, { ...init, credentials: "same-origin" }),
});
