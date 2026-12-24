"use client";

import { useEffect } from "react";

// The history streams in after the admin shell, so a link to /admin/versions#v0.1.0 arrives before
// its target exists and Next.js gives up on the hash. Scroll to it once the list has rendered.
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return null;
}
