// The admin area's roles: what Microsoft Entra calls them, what the app stores, what people see,
// and what each may do. Shared by server code and admin pages, so it must stay free of server-only
// imports.

/** Roles as the database stores them, most access first. */
export const adminRoles = ["admin", "editor", "student_worker"] as const;
export type AdminRole = (typeof adminRoles)[number];

/**
 * The app role values set up in the Entra app registration, most access first. A person assigned
 * several gets the first one they hold.
 */
export const entraAppRoles: readonly (readonly [value: string, role: AdminRole])[] = [
  ["KB.Admin", "admin"],
  ["KB.Editor", "editor"],
  ["KB.StudentWorker", "student_worker"],
];

const labels: Record<AdminRole, string> = {
  admin: "Administrator",
  editor: "Editor",
  student_worker: "Student worker",
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (adminRoles as readonly string[]).includes(value);
}

/** The role for an ID token's roles claim, or null when it holds none of the app's roles. */
export function roleFromClaims(roles: unknown): AdminRole | null {
  if (!Array.isArray(roles)) return null;
  return entraAppRoles.find(([value]) => roles.includes(value))?.[1] ?? null;
}

/** "Administrator", "Editor" or "Student worker"; anything else, such as a newer role, as given. */
export function roleLabel(role: string): string {
  return isAdminRole(role) ? labels[role] : role;
}

/**
 * Editors and administrators publish, unpublish, mark articles reviewed, set review schedules,
 * manage topics, and approve or return student workers' changes. Student workers save drafts and
 * submit them for review.
 */
export function canPublish(role: AdminRole): boolean {
  return role === "admin" || role === "editor";
}
