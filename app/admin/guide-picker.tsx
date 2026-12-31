"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, ComboBox, Description, Input, Label, ListBox } from "@heroui/react";
import { ArrowDownIcon, ArrowUpIcon, XMarkIcon } from "@heroicons/react/20/solid";
import type { RelatedGuideOption } from "@/lib/admin/articles";
import AdminFeedback from "./admin-feedback";
import { adminStyles as styles } from "./admin-styles";
import { IconTooltip } from "./icon-tooltip";

/** An article the picker offers, or one already picked: published, a draft, or in the trash. */
export type GuideOption = RelatedGuideOption;

// A long list would be slow to open and no easier to scan: typing narrows it.
const shownMatches = 50;

function searchable(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** What readers will see of a picked guide, for the editor: only published guides are listed. */
export function guideStatus(option: GuideOption | undefined) {
  if (!option) return "Deleted: not listed";
  if (option.trashed) return "In the trash: not listed";
  return option.published ? null : "Draft: listed once it’s published";
}

/** The words a picker uses, so each use can name what the guides are for. */
export type GuidePickerText = {
  /** The fieldset's legend, such as "Related guides". */
  legend: string;
  /** The line under the legend, given how many are picked and the most allowed. */
  hint: (count: number, max: number) => ReactNode;
  /** The chosen list's accessible name, such as "Chosen related guides". */
  listLabel: string;
  /** The search box's label, such as "Add a related guide". */
  addLabel: string;
  /** What announcements count, such as "related guides" in "2 of 5 related guides". */
  noun: string;
  /** The hidden form field that carries the picks as a JSON array. */
  fieldName: string;
};

type Focus = { slug: string; control: "up" | "down" | "remove" } | "search" | null;

/**
 * Up to `max` guides, in order: a search box to add one, and the picked ones with buttons to move
 * and remove each. The form gets them as one JSON array, so a save with none picked can be told
 * from a form without the field. Used for an article's related guides and a getting started page's
 * guides.
 */
export default function GuidePicker({
  text,
  max,
  options,
  selfSlug,
  value,
  onChange,
  error,
  disabled = false,
}: {
  text: GuidePickerText;
  max: number;
  options: GuideOption[];
  /** The article being edited, which can't pick itself. */
  selfSlug?: string;
  value: string[];
  onChange: (slugs: string[]) => void;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [announcement, setAnnouncement] = useState("");
  // Where focus goes once a change has re-rendered the list. A ref, since setting it needn't render.
  const pendingFocus = useRef<Focus>(null);
  // Bumped to start the search box afresh after each pick: closed and empty, rather than
  // reopening its list over the guides just chosen.
  const [searchKey, setSearchKey] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const bySlug = useMemo(() => new Map(options.map((option) => [option.slug, option])), [options]);
  const full = value.length >= max;
  const matches = useMemo(() => {
    const words = searchable(query).split(" ").filter(Boolean);
    return options
      .filter(({ slug, trashed }) => !trashed && slug !== selfSlug && !value.includes(slug))
      .filter(({ slug, title }) => {
        const text = searchable(`${title} ${slug}`);
        return words.every((word) => text.includes(word));
      })
      .slice(0, shownMatches);
  }, [options, query, selfSlug, value]);

  // Moving or removing re-renders the list, so put focus back where the person was working:
  // on the moved guide's button, the next guide's Remove, or the search box.
  useEffect(() => {
    const focus = pendingFocus.current;
    pendingFocus.current = null;
    if (!focus) return;
    if (focus === "search") {
      search.current?.focus();
    } else {
      const item = list.current?.querySelector<HTMLElement>(`[data-guide-slug="${CSS.escape(focus.slug)}"]`);
      const preferred = item?.querySelector<HTMLButtonElement>(`[data-control="${focus.control}"]:not(:disabled)`);
      (preferred ?? item?.querySelector<HTMLButtonElement>('[data-control="remove"]'))?.focus();
    }
  }, [value, searchKey]);

  const titleOf = (slug: string) => bySlug.get(slug)?.title ?? slug;

  function add(slug: string) {
    if (full || value.includes(slug)) return;
    const next = [...value, slug];
    onChange(next);
    setQuery("");
    setSearchKey((key) => key + 1);
    setAnnouncement(`Added “${titleOf(slug)}”. ${next.length} of ${max} ${text.noun}.`);
    // With the list full, the search box goes away, so focus goes to the guide just added.
    pendingFocus.current = next.length >= max ? { slug, control: "remove" } : "search";
  }

  function move(index: number, by: -1 | 1) {
    const next = [...value];
    const [slug] = next.splice(index, 1);
    next.splice(index + by, 0, slug);
    onChange(next);
    setAnnouncement(`Moved “${titleOf(slug)}” to position ${index + by + 1} of ${next.length}.`);
    pendingFocus.current = { slug, control: by < 0 ? "up" : "down" };
  }

  function remove(index: number) {
    const slug = value[index];
    const next = value.filter((_, position) => position !== index);
    onChange(next);
    setAnnouncement(`Removed “${titleOf(slug)}”. ${next.length} of ${max} ${text.noun}.`);
    const neighbour = next[index] ?? next[index - 1];
    pendingFocus.current = neighbour ? { slug: neighbour, control: "remove" } : "search";
  }

  // Enter picks the highlighted guide while the list is open. With it closed, Enter would submit
  // the article form and save the draft, which nobody typing a search means to do.
  function keepFormFromSubmitting(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.preventDefault();
  }

  return (
    <fieldset className="grid min-w-0 gap-2" aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} disabled={disabled}>
      <legend className={styles.legend}>{text.legend}</legend>
      <p id={`${id}-hint`} className={styles.hint}>{text.hint(value.length, max)}</p>
      <input type="hidden" name={text.fieldName} value={JSON.stringify(value)} />

      {value.length > 0 && (
        <ol ref={list} className="grid divide-y divide-kb-line rounded-lg border border-kb-line bg-background" aria-label={text.listLabel}>
          {value.map((slug, index) => {
            const title = titleOf(slug);
            const status = guideStatus(bySlug.get(slug));
            return (
              <li key={slug} data-guide-slug={slug} className="grid min-w-0 gap-1.5 px-2.5 py-2">
                <div className="flex min-w-0 items-baseline gap-2 text-sm leading-snug">
                  <span className="flex-none text-kb-muted" aria-hidden="true">{index + 1}.</span>
                  <span className="min-w-0 wrap-anywhere">
                    <span className="font-semibold text-kb-heading">{title}</span>
                    {status && <span className="block text-kb-muted">{status}</span>}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 ps-5">
                  <IconTooltip label="Move up">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isIconOnly
                      data-control="up"
                      aria-label={`Move “${title}” up`}
                      className={`${styles.rowAction} ${styles.rowActionIcon}`}
                      isDisabled={disabled || index === 0}
                      onPress={() => move(index, -1)}
                    >
                      <ArrowUpIcon aria-hidden="true" />
                    </Button>
                  </IconTooltip>
                  <IconTooltip label="Move down">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isIconOnly
                      data-control="down"
                      aria-label={`Move “${title}” down`}
                      className={`${styles.rowAction} ${styles.rowActionIcon}`}
                      isDisabled={disabled || index === value.length - 1}
                      onPress={() => move(index, 1)}
                    >
                      <ArrowDownIcon aria-hidden="true" />
                    </Button>
                  </IconTooltip>
                  <IconTooltip label="Remove">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isIconOnly
                      data-control="remove"
                      aria-label={`Remove “${title}”`}
                      className={`${styles.rowAction} ${styles.rowActionIcon} ${styles.rowActionDanger}`}
                      isDisabled={disabled}
                      onPress={() => remove(index)}
                    >
                      <XMarkIcon aria-hidden="true" />
                    </Button>
                  </IconTooltip>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {full ? (
        <p className={styles.hint}>Remove a guide to choose another.</p>
      ) : (
        <ComboBox
          key={searchKey}
          className={styles.field}
          fullWidth
          items={matches}
          inputValue={query}
          onInputChange={setQuery}
          selectedKey={null}
          onSelectionChange={(key) => {
            if (key !== null) add(String(key));
          }}
          allowsEmptyCollection
          // Opens as you type, or from the button or the down arrow, not on focus: focus comes back
          // to the box after each pick, and a list popping open would cover the chosen guides.
          menuTrigger="input"
          isDisabled={disabled}
        >
          <Label>{text.addLabel}</Label>
          <ComboBox.InputGroup>
            {/* On phones and touch screens the box is 44px tall and its list button 44px wide, the
                editor's touch target size; HeroUI's button is only as wide as its icon. The end
                padding keeps typed text clear of the wider button. */}
            <Input
              ref={search}
              placeholder="Search by title"
              autoComplete="off"
              onKeyDown={keepFormFromSubmitting}
              className="max-table:min-h-11 max-table:pe-11 touch:min-h-11 touch:pe-11"
            />
            {/* Named in a tooltip on hover, like the admin's other icon buttons (it's out of the Tab
                order, as the down arrow opens the list from the box). */}
            <IconTooltip label="Show guides">
              <ComboBox.Trigger aria-label="Show guides" className="max-table:w-11 max-table:pe-0 touch:w-11 touch:pe-0" />
            </IconTooltip>
          </ComboBox.InputGroup>
          <Description>Published guides and drafts. Drafts are listed once they’re published.</Description>
          {/* As wide as the field, like the editor's other lists, so it stays inside the window. */}
          <ComboBox.Popover className="w-(--trigger-width)">
            <ListBox
              className="max-h-60 overflow-y-auto"
              renderEmptyState={() => <p className="px-3 py-2 text-sm text-kb-muted">No other guides match.</p>}
            >
              {(option: GuideOption) => (
                <ListBox.Item id={option.slug} textValue={option.title}>
                  <span className="grid min-w-0 flex-1 whitespace-normal wrap-anywhere">
                    <span>{option.title}</span>
                    {!option.published && <span className="text-xs text-kb-muted">Draft</span>}
                  </span>
                </ListBox.Item>
              )}
            </ListBox>
          </ComboBox.Popover>
        </ComboBox>
      )}
      {error && <AdminFeedback id={`${id}-error`} status="danger">{error}</AdminFeedback>}
      {/* A polite live region rather than role="status", which the editor keeps for save messages. */}
      <p aria-live="polite" className="sr-only">{announcement}</p>
    </fieldset>
  );
}
