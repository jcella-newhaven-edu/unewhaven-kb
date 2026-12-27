import { Chip } from "@heroui/react";
import { roleLabel } from "@/lib/admin/roles";
import type { ManagedUser } from "@/lib/admin/users";
import SiteTime from "../site-time";

export function UserRole({ role }: { role: ManagedUser["role"] }) {
  return (
    <Chip color={role === "admin" ? "accent" : "default"} variant="soft" size="sm">
      <Chip.Label>{roleLabel(role)}</Chip.Label>
    </Chip>
  );
}

export function UserDate({ value }: { value: Date }) {
  return <SiteTime date={value} />;
}
