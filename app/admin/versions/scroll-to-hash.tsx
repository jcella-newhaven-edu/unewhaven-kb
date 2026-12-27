"use client";

import { useEffect } from "react";

// The history streams in after the admin shell, so a link to /admin/versions#v0.1.0 arrives before
// its target exists and Next.js gives up on the hash. Scroll to it once the list has rendered.
export function ScrollToHash() {
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    let id = hash;
    try {
      id = decodeURIComponent(hash);
    } catch {
      // A malformed escape such as #%E0 can't name a version; look it up as typed.
    }
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return null;
}
