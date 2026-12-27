import { describe, expect, it } from "vitest";
import { readBoundedBody } from "@/lib/request-body";

const url = "https://kb.newhaven.edu/api/admin/content/import";
const encoder = new TextEncoder();

function streamed(chunks: string[], onCancel?: () => void) {
  const pending = chunks.map((chunk) => encoder.encode(chunk));
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = pending.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
    cancel: onCancel,
  });
  // Node needs duplex for a streamed request body; the DOM types don't list it yet.
  return new Request(url, { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readBoundedBody", () => {
  it("reads a body up to the limit", async () => {
    expect(await readBoundedBody(new Request(url, { method: "POST", body: "hello" }), 5)).toEqual(encoder.encode("hello"));
    expect(await readBoundedBody(new Request(url, { method: "POST", body: "" }), 5)).toEqual(new Uint8Array());
  });

  it("joins chunks", async () => {
    expect(await readBoundedBody(streamed(["ab", "cd", "e"]), 10)).toEqual(encoder.encode("abcde"));
  });

  it("refuses a declared length over the limit without reading", async () => {
    const request = new Request(url, { method: "POST", body: "hi", headers: { "content-length": "999" } });
    expect(await readBoundedBody(request, 5)).toBeNull();
    expect(request.bodyUsed).toBe(false);
  });

  it("stops reading a body without Content-Length once it passes the limit", async () => {
    let cancelled = false;
    const request = streamed(["abc", "def", "ghi"], () => {
      cancelled = true;
    });
    expect(request.headers.get("content-length")).toBeNull();
    expect(await readBoundedBody(request, 5)).toBeNull();
    expect(cancelled).toBe(true);
  });

  it("still counts bytes when Content-Length understates the body", async () => {
    const request = new Request(url, { method: "POST", body: "too long", headers: { "content-length": "1" } });
    expect(await readBoundedBody(request, 5)).toBeNull();
  });

  it("counts bytes, not characters", async () => {
    expect(await readBoundedBody(new Request(url, { method: "POST", body: "ééé" }), 5)).toBeNull();
  });

  it("throws when there is no body", async () => {
    await expect(readBoundedBody(new Request(url), 5)).rejects.toThrow("Missing request body.");
  });
});
