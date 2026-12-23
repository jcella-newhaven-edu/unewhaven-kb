"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RouterProvider } from "@heroui/react";

// Lets HeroUI links (breadcrumbs, menu items) navigate with the App Router instead of reloading the page.
export default function AppRouterProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  return <RouterProvider navigate={(href) => router.push(href)}>{children}</RouterProvider>;
}
