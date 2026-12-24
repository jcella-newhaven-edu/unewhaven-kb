import { beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";
import { LOG_THROTTLE_MS, resetThrottledLogs, throttledLog } from "@/lib/throttled-log";

vi.mock("@/lib/log", () => ({ log: vi.fn() }));

beforeEach(() => {
  vi.mocked(log).mockReset();
  resetThrottledLogs();
});

describe("throttledLog", () => {
  it("logs each message at most once a minute and counts the lines it skipped", () => {
    const start = 1_000_000;
    expect(LOG_THROTTLE_MS).toBe(60_000);
    throttledLog("error", "Down.", { attempt: 1 }, start);
    throttledLog("error", "Down.", { attempt: 2 }, start + 1000);
    throttledLog("error", "Down.", { attempt: 3 }, start + LOG_THROTTLE_MS - 1);
    // Another message has its own allowance.
    throttledLog("warn", "Slow.", {}, start + 1000);
    throttledLog("error", "Down.", { attempt: 4 }, start + LOG_THROTTLE_MS);
    throttledLog("error", "Down.", { attempt: 5 }, start + 3 * LOG_THROTTLE_MS);

    expect(vi.mocked(log).mock.calls).toEqual([
      ["error", "Down.", { attempt: 1 }],
      ["warn", "Slow.", {}],
      ["error", "Down.", { attempt: 4, skipped: 2 }],
      ["error", "Down.", { attempt: 5 }],
    ]);
  });

  it("shares the limit between separately bundled copies of the module in one process", async () => {
    throttledLog("error", "Down.", {}, 5_000_000);
    vi.resetModules();
    const copy = await import("@/lib/throttled-log");
    const { log: copyLog } = await import("@/lib/log");
    copy.throttledLog("error", "Down.", {}, 5_000_001);
    copy.throttledLog("error", "Up again.", {}, 5_000_002);
    expect(vi.mocked(log).mock.calls.length + (copyLog === log ? 0 : vi.mocked(copyLog).mock.calls.length)).toBe(2);
    expect(vi.mocked(copyLog).mock.calls.at(-1)).toEqual(["error", "Up again.", {}]);
  });
});
