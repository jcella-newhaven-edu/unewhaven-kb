import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Knowledge base administration",
  robots: { index: false, follow: false },
  // No link previews: a shared admin link shows only its address, not the page's title or the
  // site's share image.
  openGraph: null,
  twitter: null,
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
