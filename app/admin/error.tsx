"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { adminStyles } from "./admin-styles";

// Keeps the site chrome when an admin page fails to render, and offers a retry.
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="kb-shell flex-1 pt-7 pb-16 max-[42rem]:pt-6">
      {/* As in app/error.tsx: replaces the failed admin page's tab title. */}
      <title>Something went wrong | IT Knowledge Base</title>
      <section
        role="alert"
        className="grid max-w-[34rem] justify-items-start gap-4 rounded-[0.875rem] border border-kb-line bg-kb-panel p-[clamp(1.25rem,4vw,2rem)] text-kb-muted"
      >
        <h1 className="m-0 text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.1] font-[740] tracking-[-0.045em] text-kb-heading">
          Something went wrong
        </h1>
        <p>This administration page couldn’t be loaded. Try again, or go back to the article list.</p>
        {digest && <p className="text-sm">Reference: {digest}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="button" onPress={() => retry()}>Try again</Button>
          <Link href="/admin" className={adminStyles.backLink}>Back to articles</Link>
        </div>
      </section>
    </main>
  );
}
