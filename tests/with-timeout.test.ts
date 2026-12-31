import { afterEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "@/lib/postgres";

afterEach(() => {
  vi.useRealTimers();
});

describe("withTimeout", () => {
  it("passes on the promise's value and clears its timer", async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve("answer"), 400)).resolves.toBe("answer");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes on the promise's failure and clears its timer", async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.reject(new Error("refused")), 400)).rejects.toThrow("refused");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after the time given, with the message given or a default one", async () => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => undefined);
    const named = withTimeout(never, 2000, "PostgreSQL did not answer within 2000 ms.");
    const plain = withTimeout(never, 400);
    const namedResult = expect(named).rejects.toThrow("PostgreSQL did not answer within 2000 ms.");
    const plainResult = expect(plain).rejects.toThrow("timed out after 400 ms");
    await vi.advanceTimersByTimeAsync(400);
    await plainResult;
    let settled = false;
    void named.catch(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(1599);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await namedResult;
  });
});
