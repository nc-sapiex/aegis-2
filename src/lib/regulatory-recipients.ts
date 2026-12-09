import { hasPermission, Role, type Permission } from "./permissions";

/** Roles that hold `permission`, for choosing notification audiences. Pure. */
export function rolesWithPermissionPure(permission: Permission): Role[] {
  return (Object.values(Role) as Role[]).filter((role) =>
    hasPermission([role], permission),
  );
}
