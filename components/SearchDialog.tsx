"use client";

import { createContext, startTransition, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Autocomplete } from "react-aria-components/Autocomplete";
import { Button, Kbd, ListBox, Modal, SearchField } from "@heroui/react";
import { MagnifyingGlassIcon } from "@heroicons/react/20/solid";
import { buttonStyles } from "./button-styles";
import { clearButtonTouch } from "@/app/browse-styles";
import { submitSearch } from "@/app/search/actions";
import { markSearchSubmitted } from "@/app/search/search-focus";
import { isArticleAudience } from "@/lib/article-audience";
import { guideHref } from "@/lib/browse-links";
import type { SearchResult } from "@/lib/data/search";
import { audienceSearchNotice, searchPageHref, type SearchedAudience } from "@/lib/search-audience";
import { requestEditorNavigation } from "@/lib/editor-navigation";
import AudienceChip from "./AudienceChip";
import Highlighted from "./Highlighted";
import NeedMoreHelp from "./NeedMoreHelp";
import TopicIcon from "./TopicIcon";

// Mac shows ⌘K, everything else Ctrl K. Read from the browser; the server renders the Mac version.
const noSubscribe = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

// Don't steal "/" while someone is typing in a field.
const isTypingIn = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

type SearchOpenState = [isOpen: boolean, setOpen: (open: boolean) => void];
const SearchOpenContext = createContext<SearchOpenState | null>(null);

type SearchRequest = { query: string; retry?: true };

/**
 * A result as /api/search sends it. A server older than the page sent no topic icon, where the
 * default icon shows, and no audience, since it listed every guide as for everyone.
 */
type SentResult = Omit<SearchResult, "topicIcon" | "audience"> & Partial<Pick<SearchResult, "topicIcon" | "audience">>;
/** A result as the dialog shows it: with an audience, "everyone" when the server sent none. */
type DialogResult = SentResult & Pick<SearchResult, "audience">;

type SearchResponse = {
  request: SearchRequest;
  results: DialogResult[] | null;
  inferredAudience?: SearchedAudience | null;
  taggedLeftOut?: boolean;
  otherLeftOut?: boolean;
};

// Missing from a server older than the page, which picked no audience from a search's words.
function isInferredAudience(value: unknown): value is SearchedAudience | null | undefined {
  return value === undefined || value === null || value === "students" || value === "faculty_staff";
}

function isSentResult(value: unknown): value is SentResult {
  return typeof value === "object" && value !== null
    && "slug" in value && typeof value.slug === "string"
    && "title" in value && typeof value.title === "string"
    && "summary" in value && typeof value.summary === "string"
    && "topicSlug" in value && typeof value.topicSlug === "string"
    && "topicTitle" in value && typeof value.topicTitle === "string"
    && (!("topicIcon" in value) || typeof value.topicIcon === "string")
    && (!("audience" in value) || isArticleAudience(value.audience));
}

function useSearchOpen(): SearchOpenState {
  const state = useContext(SearchOpenContext);
  if (!state) throw new Error("Search controls need a SearchProvider.");
  return state;
}

export function SearchProvider({ children }: { children: ReactNode }) {
  const state = useState(false);
  return (
    <SearchOpenContext.Provider value={state}>
      {children}
      <SearchDialog />
    </SearchOpenContext.Provider>
  );
}

type SearchTriggerProps = Pick<ComponentProps<typeof Button>, "children" | "className" | "size" | "aria-label"> & {
  "aria-keyshortcuts"?: string;
};

export function SearchTrigger({ "aria-keyshortcuts": keyShortcuts, ...props }: SearchTriggerProps) {
  const [isOpen, setOpen] = useSearchOpen();
  return (
    <Button
      {...props}
      // React Aria drops aria-keyshortcuts from Button's props, so it goes on the element itself.
      render={keyShortcuts ? (domProps) => <button {...domProps} aria-keyshortcuts={keyShortcuts} /> : undefined}
      type="button"
      variant="secondary"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onPress={() => setOpen(true)}
    />
  );
}

export function NavbarSearchTrigger() {
  const mac = useSyncExternalStore(noSubscribe, isMac, () => true);
  return (
    <SearchTrigger
      aria-label="Search guides"
      aria-keyshortcuts="Control+K Meta+K"
      size="sm"
      className="size-11 min-w-11 gap-2 border border-kb-line bg-kb-panel px-0 font-semibold text-kb-heading data-[hovered=true]:bg-kb-hover sm:h-9 sm:w-auto sm:min-w-9 sm:px-2.5 pointer-coarse:h-11"
    >
      <MagnifyingGlassIcon aria-hidden="true" className="size-5 shrink-0 sm:size-4" />
      <span className="hidden sm:inline">Search</span>
      {/* The shortcut hint is CSS content, so it isn't text inside the button: the name, "Search guides",
          starts with the visible label (WCAG 2.5.3), and aria-keyshortcuts gives screen readers the shortcut.
          HeroUI's "kbd" class styles it like its Kbd component, which needs text children. That class also sets
          word-spacing: -0.25rem, which would close the gap in "Ctrl K", so it's reset here. */}
      <kbd
        aria-hidden="true"
        data-keys={mac ? "⌘K" : "Ctrl K"}
        className="kbd hidden border-kb-line [word-spacing:normal] bg-background text-xs text-kb-muted before:content-[attr(data-keys)] lg:inline-flex"
      />
    </SearchTrigger>
  );
}

/**
 * The shared dialog searches as you type, whether opened from the homepage or the navbar.
 * Shortcuts: ⌘K or Ctrl K toggles it from anywhere; "/" opens it when not typing in a field.
 * Results come from /api/search; ↑↓ moves through them, Enter opens one.
 */
function SearchDialog() {
  const router = useRouter();
  const [isOpen, setOpen] = useSearchOpen();
  const [request, setRequest] = useState<SearchRequest>({ query: "" });
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const onOpenChange = useCallback((open: boolean) => {
    setOpen(open);
    if (!open) setRequest({ query: "" });
  }, [setOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Autocomplete forwards input keystrokes to its listbox. Handle this shortcut once.
        e.stopPropagation();
        onOpenChange(!isOpen);
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !isTypingIn(e.target)) {
        e.preventDefault();
        onOpenChange(true);
      }
    };
    // Close the modal before the search field handles Escape as a clear action.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onOpenChange]);

  // Search after a short pause in typing; an empty query loads suggestions straight away.
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(
      async () => {
        timeout = setTimeout(() => {
          controller.abort();
          setResponse({ request, results: null });
        }, 10000);
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(request.query)}`, {
            signal: controller.signal,
          });
          if (!res.ok) throw new Error("Search request failed");
          const data: unknown = await res.json();
          if (typeof data !== "object" || data === null || !("results" in data)
            || !Array.isArray(data.results) || !data.results.every(isSentResult)
            || !isInferredAudience("inferredAudience" in data ? data.inferredAudience : undefined)) {
            throw new Error("Invalid search results");
          }
          const inferredAudience = "inferredAudience" in data ? data.inferredAudience as SearchedAudience | null : null;
          // Missing from a server older than the page: nothing to say was left out.
          const taggedLeftOut = "taggedLeftOut" in data && data.taggedLeftOut === true;
          const otherLeftOut = "otherLeftOut" in data && data.otherLeftOut === true;
          const results = data.results.map((result) => ({ ...result, audience: result.audience ?? "everyone" }));
          if (!controller.signal.aborted) setResponse({ request, results, inferredAudience, taggedLeftOut, otherLeftOut });
        } catch {
          if (!controller.signal.aborted) setResponse({ request, results: null });
        } finally {
          clearTimeout(timeout);
        }
      },
      request.query.trim() && !request.retry ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request, isOpen]);

  function changeQuery(query: string) {
    setRequest((current) => current.query === query ? current : { query });
  }

  function retrySearch() {
    searchInput.current?.focus();
    setRequest({ query: request.query, retry: true });
  }

  function go(href: string) {
    onOpenChange(false);
    requestEditorNavigation(() => router.push(href));
  }

  // The same search on the results page for every audience, with no audience picked from its words.
  function searchAllAudiences(value: string) {
    onOpenChange(false);
    requestEditorNavigation(() => {
      markSearchSubmitted();
      router.push(searchPageHref(value, "all"));
    });
  }

  function seeAll(value: string) {
    onOpenChange(false);
    requestEditorNavigation(() => {
      markSearchSubmitted();
      const form = new FormData();
      form.set("q", value);
      startTransition(async () => {
        try {
          await submitSearch(form);
        } catch (error) {
          unstable_rethrow(error);
          // The action couldn't run; open the results page with a plain navigation instead.
          router.push(searchPageHref(value, null));
        }
      });
    });
  }

  const trimmed = request.query.trim();
  // Each query change and retry creates a fresh request, even when the text repeats.
  const currentResponse = response?.request === request ? response : null;
  const isPending = currentResponse === null;
  // While a new search is pending, keep the last successful results on screen so the list
  // doesn't flash empty on every keystroke. Clearing the query starts over.
  const shown = currentResponse ?? (trimmed && response?.results ? response : null);
  const shownQuery = shown ? shown.request.query.trim() : trimmed;
  const results = shown?.results ?? [];
  const failed = shown?.results === null;
  const noMatches = Boolean(shown && !failed && shownQuery && results.length === 0);
  const inferred = shownQuery && !failed ? shown?.inferredAudience ?? null : null;
  // Why the list starts with one audience's guides, or what it left out, read after the count by
  // screen readers too. Said from what was listed, as on the results page, only shorter.
  const audienceNote = inferred && audienceSearchNotice({
    audience: inferred,
    shown: results,
    taggedLeftOut: shown?.taggedLeftOut ?? false,
    otherLeftOut: shown?.otherLeftOut ?? false,
  }, true);
  const heading = shownQuery ? "Guides" : "Recently updated";
  const emptyMessage = !shown ? "Searching…"
    : failed ? "Could not load search results."
      : shownQuery ? `No guides match “${shownQuery}”.` : "No guides yet.";
  // One polite live region; its text only changes when a response arrives.
  const announcement = [
    results.length
      ? `${results.length} ${shownQuery ? "matching" : "recently updated"} ${results.length === 1 ? "guide" : "guides"}.`
      : emptyMessage,
    audienceNote,
  ].filter(Boolean).join(" ");
  const audienceLine = audienceNote && (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
      <span>{audienceNote}</span>
      {/* Underlined, as on the results page: next to the muted sentence, colour alone wouldn't mark it. */}
      <button
        type="button"
        onClick={() => searchAllAudiences(shownQuery)}
        className="inline-flex min-h-6 items-center rounded-sm font-medium text-link underline underline-offset-2 touch:min-h-11 kb-focus"
      >
        Search all audiences
      </button>
    </p>
  );

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange} variant="blur">
      <Modal.Container placement="top" size="lg">
        <Modal.Dialog className="gap-0 overflow-hidden border border-kb-line bg-background p-0">
          <Modal.Header className="px-4 pt-4 pb-0">
            <Modal.Heading className="text-lg font-semibold tracking-tight text-kb-heading">
              Search the knowledge base
            </Modal.Heading>
            {/* 44px and round on phones and touch screens, like every dialog's X (globals.css). */}
            <Modal.CloseTrigger aria-label="Close search" />
          </Modal.Header>
          <Autocomplete inputValue={request.query} onInputChange={changeQuery}>
            <div className="border-b border-border p-3">
              <SearchField aria-label="Search guides" autoFocus>
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input ref={searchInput} placeholder="Search guides…" maxLength={100} />
                  <SearchField.ClearButton className={clearButtonTouch} />
                </SearchField.Group>
              </SearchField>
            </div>

            {results.length > 0 && (
              <div className="max-h-[min(60vh,28rem)] overflow-y-auto p-2" aria-busy={isPending}>
                <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted">{heading}</p>
                {audienceLine && <div className="px-3 pb-1">{audienceLine}</div>}
                <ListBox aria-label={heading} items={results} onAction={(slug) => go(guideHref(String(slug)))}>
                  {(r) => (
                    // As on the results page: the topic's icon and name above the title, the audience label after
                    // it and the summary's matching words marked. The topic comes after the title in the option,
                    // so the option's name starts with the title.
                    <ListBox.Item id={r.slug} textValue={r.title} className="min-w-0 flex-col items-start gap-0.5 rounded-lg px-3 py-2.5">
                      <span className="min-w-0 font-semibold text-kb-heading wrap-anywhere">
                        <Highlighted text={r.title} query={shownQuery} />
                        {/* Inside the option, so its name says who the guide is for, as the pages' lists do. */}
                        <AudienceChip audience={r.audience} separated className="ms-1 align-[0.0625rem]" />
                      </span>
                      {" "}
                      <span className="order-first flex min-w-0 items-center gap-1.5 text-xs text-kb-muted">
                        <TopicIcon icon={r.topicIcon} drawing="micro" className="size-3.5 flex-none text-link" />
                        <span className="min-w-0 wrap-anywhere">{r.topicTitle}</span>
                      </span>
                      {r.summary && " "}
                      {r.summary && (
                        <span className="line-clamp-1 w-full min-w-0 text-sm text-kb-muted">
                          <Highlighted text={r.summary} query={shownQuery} />
                        </span>
                      )}
                    </ListBox.Item>
                  )}
                </ListBox>
              </div>
            )}
          </Autocomplete>

          <p role="status" className="sr-only">{announcement}</p>
          {results.length === 0 && (
            // Scrolls on its own, like the results list, so the search field and footer stay in view.
            // At least half the screen's height, so the whole dialog still fits on a 320 by 568 phone,
            // and on taller screens all but 24rem, the room the dialog's other parts need.
            <div className="max-h-[max(50dvh,calc(100dvh-24rem))] min-w-0 overflow-y-auto px-5 py-8 text-center text-sm text-muted">
              <p className="wrap-anywhere">{emptyMessage}</p>
              {noMatches && audienceLine && <div className="mt-2 flex justify-center">{audienceLine}</div>}
              {failed && <Button type="button" size="sm" variant="secondary" onPress={retrySearch} className={`mt-3 ${buttonStyles.touchHeight}`}>Retry search</Button>}
              {noMatches && <NeedMoreHelp headingId="search-dialog-help-heading" headingLevel={3} showCopyLink={false} className="mt-5" />}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted">
            {/* Keyboard hints, so not on phones and touch screens, which have no arrow keys to press. */}
            <span className="flex items-center gap-3 touch:hidden">
              <span className="flex items-center gap-1">
                <Kbd><Kbd.Abbr keyValue="up" className="text-kb-heading" /></Kbd>
                <Kbd><Kbd.Abbr keyValue="down" className="text-kb-heading" /></Kbd>
                to move
              </span>
              <span className="flex items-center gap-1">
                <Kbd><Kbd.Abbr keyValue="enter" className="text-kb-heading" /></Kbd>
                to open
              </span>
              <span className="hidden items-center gap-1 sm:flex">
                {/* Text, not HeroUI's escape glyph, which reads like a "refresh" arrow. Every key is
                    heading-coloured, 11.8:1 on the key's fill, like the rest of the site's labels. */}
                <Kbd><Kbd.Content className="text-kb-heading">Esc</Kbd.Content></Kbd>
                to close
              </span>
            </span>
            {trimmed && (
              <button
                type="button"
                onClick={() => seeAll(trimmed)}
                className="ms-auto inline-flex items-center rounded-sm font-medium text-link hover:underline touch:min-h-11 kb-focus"
              >
                See all results
              </button>
            )}
          </div>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
