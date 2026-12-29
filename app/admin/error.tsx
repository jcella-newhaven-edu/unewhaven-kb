"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { browseStyles } from "../browse-styles";
import { adminStyles } from "./admin-styles";

// Keeps the site chrome when an admin page fails to render, and offers a retry.
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="kb-shell flex-1 pt-7 pb-16 max-sm:pt-6">
      {/* As in app/error.tsx: replaces the failed admin page's tab title. */}
      <title>Something went wrong | IT Knowledge Base</title>
      <section
        role="alert"
        className="grid max-w-[34rem] justify-items-start gap-4 rounded-card border border-kb-line bg-kb-panel p-[clamp(1.25rem,4vw,2rem)] text-kb-muted"
      >
        <h1 className={`m-0 ${browseStyles.headingText}`}>
          Something went wrong
        </h1>
        <p>This administration page couldn’t be loaded. Try again, or go back to the article list.</p>
        {digest && <p className="text-sm">Reference: {digest}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="button" onPress={() => retry()}>Try again</Button>
          <Link href="/admin" className={adminStyles.textAction}>Back to articles</Link>
        </div>
      </section>
    </main>
  );
}
