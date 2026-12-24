import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Footer from "@/components/Footer";
import { AdminBuildInfo } from "@/app/admin/build-info";

const sha = "0123456789abcdef0123456789abcdef01234567";
const time = new Date("2026-12-23T15:42:00Z");

function stubBuild({ time = "", commit = "" }: { time?: string; commit?: string }) {
  vi.stubEnv("KB_VERSION", "0.1.0");
  vi.stubEnv("KB_BUILD_TIME", time);
  vi.stubEnv("KB_BUILD_COMMIT", commit);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Footer", () => {
  it("shows the version, build number and short commit", () => {
    stubBuild({ time: "2026-12-23T15:42:00.000Z", commit: sha });
    render(<Footer />);
    expect(screen.getByText("v0.1.0 · build 20261223.1542 (0123456)")).toBeTruthy();
  });

  it("leaves out the commit when none is known", () => {
    stubBuild({ time: "2026-12-23T15:42:00.000Z" });
    render(<Footer />);
    expect(screen.getByText("v0.1.0 · build 20261223.1542")).toBeTruthy();
  });

  it("shows a development marker under next dev", () => {
    stubBuild({});
    render(<Footer />);
    expect(screen.getByText("v0.1.0 · development")).toBeTruthy();
  });
});

describe("AdminBuildInfo", () => {
  it("shows the build time and links the full commit", () => {
    const { container } = render(<AdminBuildInfo info={{ version: "0.1.0", time, commit: sha }} />);
    expect(container.textContent).toMatch(/^Version 0\.1\.0 · Build 20261223\.1542 · Built Dec 23, 2026, 3:42\sPM UTC · Commit 0123456789abcdef/);
    expect(container.querySelector("time")?.getAttribute("dateTime")).toBe("2026-12-23T15:42:00.000Z");
    expect(screen.getByRole("link", { name: sha }).getAttribute("href")).toBe(
      `https://github.com/jcella-newhaven-edu/unewhaven-kb/commit/${sha}`,
    );
  });

  it("has no commit link when no commit is known", () => {
    const { container } = render(<AdminBuildInfo info={{ version: "0.1.0", time, commit: null }} />);
    expect(container.textContent).not.toMatch(/Commit/);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("reads the inlined values by default and marks a development server", () => {
    stubBuild({});
    const { container } = render(<AdminBuildInfo />);
    expect(container.textContent).toBe("Version 0.1.0 · Development server (next dev)");
    expect(container.querySelector("time")).toBeNull();
  });
});
