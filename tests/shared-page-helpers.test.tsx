import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuideCount } from "@/app/browse-sidebar";
import { browseStyles } from "@/app/browse-styles";
import { errorDigest } from "@/app/error-digest";

describe("GuideCount", () => {
  it("shows the bare number and gives screen readers the guide count, as a side column choice's", () => {
    const { container } = render(<GuideCount n={17} />);
    const count = container.firstElementChild as HTMLElement;
    expect(count.className).toBe(browseStyles.sidebarCount);
    expect(count.querySelector("[aria-hidden=true]")?.textContent).toBe("17");
    expect(count.querySelector(".sr-only")?.textContent).toBe("17 guides");
  });

  it("takes its own class and a prefix for what screen readers hear", () => {
    const { container } = render(<GuideCount n={1} className="ms-2" prefix=", " />);
    const count = container.firstElementChild as HTMLElement;
    expect(count.className).toBe("ms-2");
    expect(count.querySelector(".sr-only")?.textContent).toBe(", 1 guide");
  });
});

describe("errorDigest", () => {
  it("reads a server error's digest and nothing else", () => {
    expect(errorDigest(Object.assign(new Error("Failed"), { digest: "abc123" }))).toBe("abc123");
    expect(errorDigest(Object.assign(new Error("Failed"), { digest: 42 }))).toBeUndefined();
    expect(errorDigest(new Error("Failed"))).toBeUndefined();
    expect(errorDigest({ digest: "abc123" })).toBeUndefined();
    expect(errorDigest(null)).toBeUndefined();
  });
});
