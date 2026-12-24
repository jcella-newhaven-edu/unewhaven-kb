import "server-only";

// An entry that expires at once is not stored, so it adds nothing to the in-memory cache.
export const notCached = { revalidate: 0, expire: 0 };
