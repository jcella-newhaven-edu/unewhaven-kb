import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import TopicFocus from "@/app/topics/topic-focus";
import LinkChoiceRecorder, { takeLinkChoice } from "@/components/LinkChoice";

// A page that doesn't mount TopicFocus, such as the home page or an article, with a link to a topic.
function OtherPage({ href, group }: { href: string; group?: string }) {
  return (
    <main>
      <div data-link-group={group}>
        <a href={href} onClick={(event) => event.preventDefault()}>Printing</a>
      </div>
    </main>
  );
}

// A topic page, reduced to what TopicFocus looks for.
function TopicPage({ slug }: { slug: string }) {
  return (
    <main>
      <h1 id="topics-heading" tabIndex={-1}>{slug}</h1>
      <nav aria-label="Choose a topic" data-link-group="topic-nav">
        <a href={`/topics/${slug}`} aria-current="page">{slug}</a>
      </nav>
      <TopicFocus headingId="topics-heading" />
    </main>
  );
}

/** Clicks the link on one page, then opens the next at `to`, as a client-side navigation does. */
function clickThrough(from: ReturnType<typeof render>, to: string, next: React.ReactNode) {
  fireEvent.click(from.getByRole("link"));
  from.unmount();
  window.history.pushState({}, "", to);
  return render(next);
}

beforeEach(() => {
  render(<LinkChoiceRecorder />);
  takeLinkChoice();
});

afterEach(() => {
  window.history.pushState({}, "", "/");
  delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
});

describe("LinkChoiceRecorder", () => {
  it("records the clicked link's path and group once", () => {
    const page = render(<OtherPage href="/topics/printing?x=1" group="cards" />);
    fireEvent.click(page.getByRole("link"));
    expect(takeLinkChoice()).toEqual({ pathname: "/topics/printing", group: "cards" });
    expect(takeLinkChoice()).toBeNull();
  });

  it.each([
    ["Cmd", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["right-button", { button: 2 }],
  ])("doesn't record a %s click, which leaves this page where it is", (_, init) => {
    const page = render(<OtherPage href="/topics/printing" />);
    fireEvent.click(page.getByRole("link"));
    fireEvent.click(page.getByRole("link"), init);
    expect(takeLinkChoice()).toBeNull();
  });

  it("doesn't record a link that opens in another tab or downloads", () => {
    const page = render(<OtherPage href="/topics/printing" />);
    const link = page.getByRole("link");
    link.setAttribute("target", "_blank");
    fireEvent.click(link);
    expect(takeLinkChoice()).toBeNull();
    link.setAttribute("target", "_self");
    fireEvent.click(link);
    expect(takeLinkChoice()).toEqual({ pathname: "/topics/printing", group: null });
    link.setAttribute("download", "");
    fireEvent.click(link);
    expect(takeLinkChoice()).toBeNull();
  });

  it("ignores an SVG link instead of failing on its href", () => {
    const page = render(<OtherPage href="/topics/printing" />);
    fireEvent.click(page.getByRole("link"));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const svgLink = document.createElementNS("http://www.w3.org/2000/svg", "a");
    svgLink.setAttribute("href", "/topics/printing");
    svg.append(svgLink);
    page.getByRole("main").append(svg);
    fireEvent.click(svgLink);
    expect(takeLinkChoice()).toBeNull();
  });

  it("forgets the link when something that isn't a link is clicked", () => {
    const page = render(<OtherPage href="/topics/printing" />);
    fireEvent.click(page.getByRole("link"));
    fireEvent.click(page.getByRole("main"));
    expect(takeLinkChoice()).toBeNull();
  });
});

describe("TopicFocus", () => {
  it("gives focus to the heading when a link on another kind of page opens a topic, such as a home page card", () => {
    const home = render(<OtherPage href="/topics/printing" />);
    const topic = clickThrough(home, "/topics/printing", <TopicPage slug="printing" />);
    expect(document.activeElement).toBe(topic.getByRole("heading", { level: 1 }));
  });

  it("gives focus to the chosen link in the new topic list after a choice in the topic list", () => {
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", { configurable: true, value: () => true });
    const before = render(<OtherPage href="/topics/printing" group="topic-nav" />);
    const topic = clickThrough(before, "/topics/printing", <TopicPage slug="printing" />);
    expect(document.activeElement).toBe(topic.getByRole("link"));
  });

  it("does nothing when the click led somewhere else first", () => {
    const home = render(<OtherPage href="/articles/add-printer" />);
    clickThrough(home, "/topics/printing", <TopicPage slug="printing" />);
    expect(document.activeElement).toBe(document.body);
  });

  it("does nothing when focus wasn't lost", () => {
    const home = render(<OtherPage href="/topics/printing" />);
    fireEvent.click(home.getByRole("link"));
    const header = document.createElement("a");
    header.href = "/";
    document.body.append(header);
    try {
      header.focus();
      home.unmount();
      window.history.pushState({}, "", "/topics/printing");
      render(<TopicPage slug="printing" />);
      expect(document.activeElement).toBe(header);
    } finally {
      header.remove();
    }
  });

  it("does nothing on a first load", () => {
    window.history.pushState({}, "", "/topics/printing");
    render(<TopicPage slug="printing" />);
    expect(document.activeElement).toBe(document.body);
  });
});
