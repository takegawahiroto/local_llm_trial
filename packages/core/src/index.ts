export * from "./deps";

import * as coreTables from "./infra/db-drizzle-pg/schemas";
import { userCredentialsTable } from "@pkshatechnology/onion-shared/basicAuth/infra/drizzle-pg";

export const schemas = {
  ...coreTables,
  userCredentials: userCredentialsTable,
};
