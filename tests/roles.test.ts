import { describe, expect, it } from "vitest";
import { canPublish, isAdminRole, roleFromClaims, roleLabel } from "@/lib/admin/roles";

describe("roleFromClaims", () => {
  it("maps each Entra app role value to its role", () => {
    expect(roleFromClaims(["KB.Admin"])).toBe("admin");
    expect(roleFromClaims(["KB.Editor"])).toBe("editor");
    expect(roleFromClaims(["KB.StudentWorker"])).toBe("student_worker");
  });

  it("gives the most access when a token holds several: administrator, then editor, then student worker", () => {
    expect(roleFromClaims(["KB.StudentWorker", "KB.Editor", "KB.Admin"])).toBe("admin");
    expect(roleFromClaims(["KB.StudentWorker", "KB.Editor"])).toBe("editor");
    expect(roleFromClaims(["KB.StudentWorker", "Other.Role"])).toBe("student_worker");
  });

  it("denies a token without one of the app's roles, matching values exactly", () => {
    expect(roleFromClaims(undefined)).toBeNull();
    expect(roleFromClaims("KB.Admin")).toBeNull();
    expect(roleFromClaims([])).toBeNull();
    expect(roleFromClaims(["kb.studentworker", "KB.Student", "Student worker"])).toBeNull();
  });
});

describe("roles", () => {
  it("names each role", () => {
    expect(roleLabel("admin")).toBe("Administrator");
    expect(roleLabel("editor")).toBe("Editor");
    expect(roleLabel("student_worker")).toBe("Student worker");
    expect(roleLabel("someone_new")).toBe("someone_new");
    expect(isAdminRole("student_worker")).toBe(true);
    expect(isAdminRole("student")).toBe(false);
  });

  it("lets editors and administrators publish, but not student workers", () => {
    expect(canPublish("admin")).toBe(true);
    expect(canPublish("editor")).toBe(true);
    expect(canPublish("student_worker")).toBe(false);
  });
});
