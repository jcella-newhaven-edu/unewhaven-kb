import "server-only";
import { clientHash } from "@/lib/client-hash";

// Per-address daily caps kept only in this process, shared by article feedback, article view counts
// and search insights. Each address is remembered by a keyed hash (see lib/client-hash.ts), never stored in the
// database, and forgotten when the day changes or the process restarts. A restart at most lets an
// address count again that day.
//
// A module instance is per bundle (pages, route handlers and server actions are bundled apart), so
// each feature creates its caps in the one module that uses them.

export type DailyClaim =
  | {
    status: "claimed";
    /** The address's first claim for this scope today. */
    first: boolean;
    /** Gives the claim back, when nothing was counted. */
    release: () => void;
    /** Uses up the address's claims for this scope today. */
    exhaust: () => void;
  }
  | { status: "limited" };

// The count of an address whose claims were used up by exhaust(). Past every cap, and release()
// never lowers it.
const EXHAUSTED = Number.POSITIVE_INFINITY;

/**
 * Caps how many times each client address can be counted per scope (such as an article) per day.
 * `purpose` keeps one feature's hashes from matching another's. Past `maxKeys` remembered address
 * and scope pairs, a new pair is refused for the rest of the day, so a flood of addresses can't
 * grow the map without bound.
 */
export function createDailyClientCaps({ purpose, perScope, maxKeys }: { purpose: string; perScope: number; maxKeys: number }) {
  const state = { day: "", counts: new Map<string, number>() };

  return {
    /**
     * Reserves one of this address's counts for `scope` on `day`, or "limited" past the caps.
     * Synchronous, so concurrent requests can't pass the cap together. `day` is decided by the
     * caller, which stores counts under the same day.
     */
    claim(scope: string, forwardedFor: string | null, day: string): DailyClaim {
      if (state.day !== day) {
        state.day = day;
        state.counts = new Map();
      }
      // 16 bytes of the hash keep collisions negligible at this size and the map small.
      const key = clientHash(forwardedFor, scope ? `${purpose}:${scope}` : purpose).subarray(0, 16).toString("base64url");
      const count = state.counts.get(key) ?? 0;
      if (count >= perScope) return { status: "limited" };
      if (count === 0 && state.counts.size >= maxKeys) return { status: "limited" };
      const counts = state.counts;
      counts.set(key, count + 1);
      let settled = false;
      return {
        status: "claimed",
        first: count === 0,
        release: () => {
          if (settled) return;
          settled = true;
          const current = counts.get(key) ?? 0;
          // Another request from this address used up its claims for the day (exhaust()) while
          // this one was in flight: giving one back would let the address count again.
          if (current === EXHAUSTED) return;
          if (current <= 1) counts.delete(key);
          else counts.set(key, current - 1);
        },
        exhaust: () => {
          if (settled) return;
          settled = true;
          counts.set(key, EXHAUSTED);
        },
      };
    },
    /** Forgets today's counts. For tests. */
    reset() {
      state.day = "";
      state.counts = new Map();
    },
  };
}
