export * from "./deps";

import { userCredentialsTable } from "@pkshatechnology/onion-shared/basicAuth/infra/drizzle-pg";
import * as coreTables from "./infra/db-drizzle-pg/schemas";

export const schemas = {
  ...coreTables,
  userCredentials: userCredentialsTable,
};
