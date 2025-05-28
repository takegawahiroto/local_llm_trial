import { createModule, createToken } from "../di";
import { DrizzleUserRepository } from "./infra/drizzle/user-repository";
import { DrizzlePermissionRepository } from "./infra/drizzle/permission-repository";
import { PermissionRepository, UserRepository } from "./domain/repository";
import { ResourcePermissionDefaultPolicy } from "./domain/model";
import { Database } from "./infra/drizzle/database";

const USER_REPOSITORY = createToken<UserRepository>("Authn.UserRepository");
const PERMISSION_REPOSITORY = createToken<PermissionRepository>(
	"Authn.PermissionRepository",
);
const RESOURCE_PERMISSION_DEFAULT_POLICY =
	createToken<ResourcePermissionDefaultPolicy>(
		"Authn.ResourcePermissionDefaultPolicy",
	);

const DRIZZLE_DATABASE = createToken<Database>("Authn.Database");

export const AuthnModule = createModule({
	providers: [
		{
			token: USER_REPOSITORY,
			implementations: {
				drizzle: {
					useFactory: (c) =>
						new DrizzleUserRepository(c.resolve(DRIZZLE_DATABASE)),
				},
			},
			default: "drizzle",
		},
		{
			token: PERMISSION_REPOSITORY,
			implementations: {
				drizzle: {
					useFactory: (c) =>
						new DrizzlePermissionRepository(c.resolve(DRIZZLE_DATABASE)),
				},
			},
			default: "drizzle",
		},
		{
			token: RESOURCE_PERMISSION_DEFAULT_POLICY,
			useValue: (_) => ({ canRead: false, canWrite: false }),
		},
	],
	exports: {
		USER_REPOSITORY,
		PERMISSION_REPOSITORY,
		RESOURCE_PERMISSION_DEFAULT_POLICY,
	},
});
