export const PLATFORM_ROLES = {
  SUPER_ADMIN: "PLATFORM_SUPER_ADMIN",
  OPERATIONS_ADMIN: "PLATFORM_OPERATIONS_ADMIN",
  SUPPORT_ADMIN: "PLATFORM_SUPPORT_ADMIN",
} as const;

export const PLATFORM_ROLE_VALUES = Object.values(PLATFORM_ROLES);

export const LEGACY_ROLE_ALIASES: Record<string, string[]> = {
  SUPER_ADMIN: [PLATFORM_ROLES.SUPER_ADMIN],
  ADMIN: ["SCHOOL_ADMIN"],
  PARENT: ["GUARDIAN"],
};

export function expandRoleAliases(roles: Iterable<string>): string[] {
  const expanded = new Set<string>();
  for (const role of roles) {
    expanded.add(role);
    for (const alias of LEGACY_ROLE_ALIASES[role] ?? []) expanded.add(alias);
  }
  return Array.from(expanded);
}

export function collectUserRoles(
  user: any,
  schoolId?: string | null,
): string[] {
  // The JWT `roles` claim is the authoritative role set for the active
  // session, while `userRoles` carries the richer database rows used for
  // permission screens. Merge both instead of choosing one: accounts whose
  // role row belongs to a legacy/global record previously lost their portal
  // navigation (for example a parent without a GUARDIAN row in this tenant).
  const roles = new Set<string>();

  if (Array.isArray(user?.roles)) {
    for (const role of user.roles) {
      if (typeof role === "string" && role.trim()) roles.add(role);
    }
  }

  if (Array.isArray(user?.userRoles)) {
    for (const userRole of user.userRoles) {
      const roleSchoolId =
        userRole?.role?.schoolId ?? userRole?.schoolId ?? null;
      const matchesScope =
        !roleSchoolId ||
        schoolId == null ||
        roleSchoolId === schoolId;
      if (!matchesScope) continue;

      const name = userRole?.role?.name || userRole?.role || userRole;
      if (typeof name === "string" && name.trim()) roles.add(name);
    }
  }

  return expandRoleAliases(roles);
}

export function isPlatformRole(role: string): boolean {
  return (PLATFORM_ROLE_VALUES as string[]).includes(role);
}

export function isPlatformAdmin(roles: Iterable<string>): boolean {
  return expandRoleAliases(roles).some(
    (role) => isPlatformRole(role) || role === "SUPER_ADMIN",
  );
}

export function isPlatformSuperAdmin(roles: Iterable<string>): boolean {
  return expandRoleAliases(roles).includes(PLATFORM_ROLES.SUPER_ADMIN);
}

export function isPlatformOperator(roles: Iterable<string>): boolean {
  return expandRoleAliases(roles).some(
    (role) =>
      role === PLATFORM_ROLES.SUPER_ADMIN ||
      role === PLATFORM_ROLES.OPERATIONS_ADMIN ||
      role === "SUPER_ADMIN",
  );
}

export type AppPortal =
  | "PLATFORM"
  | "SCHOOL"
  | "TEACHER"
  | "STUDENT"
  | "PARENT"
  | "ACCOUNTANT"
  | "LIBRARIAN"
  | "HR"
  | "RECEPTIONIST"
  | "TRANSPORT"
  | "HEALTH";

function hasAnyRole(roles: string[], candidates: string[]): boolean {
  return candidates.some((role) => roles.includes(role));
}

/**
 * Single source of truth for which workspace shell a user should receive.
 * School leadership takes precedence over extra teaching duties so a principal
 * or school admin who also teaches still sees the school workspace.
 */
export function getPortalForRoles(rolesInput: Iterable<string>): AppPortal {
  const roles = expandRoleAliases(rolesInput);
  if (roles.some((role) => isPlatformRole(role) || role === "SUPER_ADMIN")) {
    return "PLATFORM";
  }
  if (hasAnyRole(roles, ["SCHOOL_ADMIN", "PRINCIPAL"])) return "SCHOOL";
  if (roles.includes("TEACHER")) return "TEACHER";
  if (roles.includes("ACCOUNTANT")) return "ACCOUNTANT";
  if (roles.includes("LIBRARIAN")) return "LIBRARIAN";
  if (hasAnyRole(roles, ["HR", "HR_OFFICER", "HR_MANAGER"])) return "HR";
  if (roles.includes("RECEPTIONIST")) return "RECEPTIONIST";
  if (hasAnyRole(roles, ["TRANSPORT_OFFICER", "DRIVER"])) return "TRANSPORT";
  if (hasAnyRole(roles, ["NURSE", "MEDICAL_OFFICER"])) return "HEALTH";
  if (hasAnyRole(roles, ["PARENT", "GUARDIAN"])) return "PARENT";
  if (roles.includes("STUDENT")) return "STUDENT";
  return "SCHOOL";
}

export function defaultLandingForRoles(rolesInput: Iterable<string>): string {
  switch (getPortalForRoles(rolesInput)) {
    case "PLATFORM":
      return "/super-admin";
    case "TEACHER":
      return "/teacher/dashboard";
    case "STUDENT":
      return "/student/dashboard";
    case "PARENT":
      return "/parent/dashboard";
    case "ACCOUNTANT":
      return "/accountant/dashboard";
    case "LIBRARIAN":
      return "/librarian/dashboard";
    case "HR":
      return "/dashboard/hr";
    case "RECEPTIONIST":
      return "/receptionist/dashboard";
    case "TRANSPORT":
      return "/dashboard/transport";
    case "HEALTH":
      return "/health";
    default:
      return "/dashboard";
  }
}

const SHARED_DASHBOARD_PREFIXES = [
  "/dashboard/messages",
  "/dashboard/announcements",
  "/dashboard/notifications",
];

function isSchoolWorkspacePath(pathname: string): boolean {
  return (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/communications" ||
    pathname.startsWith("/communications/") ||
    pathname === "/inventory" ||
    pathname.startsWith("/inventory/") ||
    pathname === "/assets" ||
    pathname.startsWith("/assets/") ||
    pathname === "/procurement" ||
    pathname.startsWith("/procurement/")
  );
}

/**
 * Route-level portal guard used by middleware and layouts. Backend guards
 * remain authoritative for data; this stops users from rendering a workspace
 * that does not belong to their role when they paste a direct URL.
 */
export function canAccessAppPath(
  rolesInput: Iterable<string>,
  pathname: string,
): boolean {
  const roles = expandRoleAliases(rolesInput);
  const portal = getPortalForRoles(roles);
  const path = pathname.split("?")[0] || "/";

  if (path === "/profile" || path.startsWith("/profile/")) return true;

  if (path === "/super-admin" || path.startsWith("/super-admin/")) {
    return portal === "PLATFORM";
  }

  if (portal === "PLATFORM") {
    // Platform users keep access to school paths only for audited, read-only
    // support sessions. Their workspace shell stays the platform console.
    return true;
  }

  const sharedDashboard = SHARED_DASHBOARD_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );

  switch (portal) {
    case "SCHOOL":
      if (isSchoolWorkspacePath(path)) return true;
      if (path === "/content-library") return true;
      if (
        path === "/health" ||
        path.startsWith("/health/") ||
        path === "/accountant" ||
        path.startsWith("/accountant/") ||
        path === "/librarian" ||
        path.startsWith("/librarian/") ||
        path === "/receptionist" ||
        path.startsWith("/receptionist/") ||
        path === "/transport" ||
        path.startsWith("/transport/")
      ) {
        return true;
      }
      return false;
    case "TEACHER":
      return path.startsWith("/teacher") || path === "/content-library" || sharedDashboard;
    case "STUDENT":
      return path.startsWith("/student") || sharedDashboard;
    case "PARENT":
      return path.startsWith("/parent") || sharedDashboard;
    case "ACCOUNTANT":
      return path.startsWith("/accountant") || sharedDashboard;
    case "LIBRARIAN":
      return path.startsWith("/librarian") || sharedDashboard;
    case "HR":
      return (
        path === "/dashboard/hr" ||
        path.startsWith("/dashboard/hr/") ||
        sharedDashboard
      );
    case "RECEPTIONIST":
      return path.startsWith("/receptionist") || sharedDashboard;
    case "TRANSPORT":
      return (
        path === "/dashboard/transport" ||
        path.startsWith("/dashboard/transport/") ||
        path.startsWith("/transport") ||
        sharedDashboard
      );
    case "HEALTH":
      return path.startsWith("/health") || sharedDashboard;
    default:
      return sharedDashboard;
  }
}

export function getActiveSupportGrantId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("supportGrantId");
}

export function hasPlatformPermission(
  permissions: Iterable<string>,
  required: string,
): boolean {
  const set = new Set(permissions);
  return set.has("*") || set.has(required);
}
