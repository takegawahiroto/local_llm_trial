import { hc } from "hono/client";
import type { App } from "@repo/api/types";

export const apiClient = hc<App>(window.location.origin)
