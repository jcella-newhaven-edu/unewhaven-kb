"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { PlusIcon, TrashIcon } from "@heroicons/react/20/solid";
import { Button, Input, Tooltip } from "@heroui/react";
import type { JSONContent } from "@tiptap/core";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import {
  ArticleAccordion,
  ArticleAccordionItem,
  ArticleAlertNode,
  ArticleImage,
  ArticleTab,
  ArticleTabs,
} from "./editor-extensions";
import ArticleAlert from "@/components/ArticleAlert";
import {
  articleAlertStatuses,
  articleAlertTitleMaxLength,
  defaultArticleAlertStatus,
  isArticleAlertStatus,
} from "@/lib/article-alert";
import { articleImageAltMaxLength, validArticleImageSrc } from "@/lib/article-media";
import { minWidthQuery } from "@/lib/breakpoints";
import AdminSelect from "../admin-select";
import { adminStyles } from "../admin-styles";

const nodePanel = "my-3 overflow-hidden rounded-xl border border-kb-line bg-kb-panel";
// A block's header: its name, then its buttons, always on one row. The buttons stay together at the
// end, and if the row is still too narrow the name wraps beside them. Below sm, Add is an icon
// (addButton), so "Tabbed content" fits beside two 44px buttons on a 375px phone; on a 320px one
// the name takes two lines, still within the buttons' height.
const nodeToolbar = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-2 text-sm text-kb-heading";
const nodeButtons = "flex items-center gap-1";
// Add tab or Add section: a pill with its label from sm, a 44px circle with just the + below it,
// where the label stays as the button's name for screen readers and shows in a tooltip.
const addButton = "touch:h-11 max-sm:w-11 max-sm:px-0";
const addText = "max-sm:sr-only";
// A field with its Remove button (an image's alt text, a tab's or section's title). On phones the
// label sits over the field, so the field and its 44px Remove button keep one row between them;
// from sm, all three share one row. A hint or error under it takes the whole width.
const nodeField = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-2.5 py-2 text-sm text-kb-heading sm:grid-cols-[auto_minmax(0,1fr)_auto] [&>input]:w-full [&>input]:min-w-0 [&>label]:col-span-full [&>label]:font-bold sm:[&>label]:col-span-1 [&>p]:col-span-full";
const maxPanels = 8;
const maxTitleLength = 80;
const alertTypes = Object.entries(articleAlertStatuses).map(([value, label]) => ({ value, label }));

const groups = {
  articleTabs: {
    heading: "Tabbed content",
    nodeType: "articleTab",
    titleAttribute: "label",
    panelLabel: "Tab",
    deleteLabel: "Remove tab group",
    minPanels: 2,
  },
  articleAccordion: {
    heading: "Accordion",
    nodeType: "articleAccordionItem",
    titleAttribute: "title",
    panelLabel: "Section",
    deleteLabel: "Remove accordion",
    minPanels: 1,
  },
} as const;

export type ArticlePanelGroup = keyof typeof groups;

export function articlePanel(group: ArticlePanelGroup, number: number): JSONContent {
  const { nodeType, titleAttribute, panelLabel } = groups[group];
  return {
    type: nodeType,
    attrs: { [titleAttribute]: `${panelLabel} ${number}` },
    content: [{ type: "paragraph" }],
  };
}

function ImageView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const altId = useId();
  const { src, alt } = node.attrs as { src?: unknown; alt?: unknown };
  const altText = typeof alt === "string" ? alt : "";
  // Saving rejects an image without alt text, so flag it here first.
  const altMissing = !altText.trim();
  const altHintId = `${altId}-hint`;

  return (
    <NodeViewWrapper as="figure" className={`${nodePanel} data-[selected]:outline-2 data-[selected]:outline-offset-2 data-[selected]:outline-focus`} data-selected={selected || undefined}>
      {validArticleImageSrc(src) && (
        // eslint-disable-next-line @next/next/no-img-element -- Editorial image URLs may come from any HTTPS origin.
        <img src={src} alt={altText} loading="lazy" referrerPolicy="no-referrer" className="mx-auto block max-h-96 max-w-full object-contain" />
      )}
      <div className={nodeField} contentEditable={false}>
        <label htmlFor={altId}>Alt text</label>
        <Input
          id={altId}
          value={altText}
          maxLength={articleImageAltMaxLength}
          aria-invalid={altMissing || undefined}
          aria-describedby={altMissing ? altHintId : undefined}
          onChange={(event) => updateAttributes({ alt: event.target.value })}
          onKeyDown={preventFormSubmit}
        />
        <RemoveNodeButton label="Remove image" remove={deleteNode} />
        {altMissing && <p id={altHintId} className={adminStyles.error}>Enter alt text that describes the image.</p>}
      </div>
    </NodeViewWrapper>
  );
}

function AlertView({ editor, node, updateAttributes, deleteNode }: NodeViewProps) {
  const titleId = useId();
  const { status, title } = node.attrs;
  const alertStatus = isArticleAlertStatus(status) ? status : defaultArticleAlertStatus;

  return (
    <NodeViewWrapper>
      <ArticleAlert status={alertStatus} title={null}>
        {/* The fields' edges are a step darker (lighter in dark mode) here, so they stand out at
            3:1 on the callout's tint as well as on their own fill. */}
        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 [--field-border:var(--kb-control-line-strong)]" contentEditable={false}>
          <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(7rem,0.55fr)_minmax(0,1fr)]">
            <AdminSelect
              label="Alert type"
              options={alertTypes}
              value={alertStatus}
              onChange={(status) => updateAttributes({ status })}
            />
            <div className={adminStyles.field}>
              <label htmlFor={titleId}>Alert title</label>
              <Input
                id={titleId}
                fullWidth
                className="min-w-0"
                value={typeof title === "string" ? title : ""}
                maxLength={articleAlertTitleMaxLength}
                placeholder="Optional"
                onChange={(event) => updateAttributes({ title: event.target.value })}
                onKeyDown={preventFormSubmit}
              />
            </div>
          </div>
          <RemoveNodeButton label="Remove alert" remove={deleteNode} />
        </div>
        <NodeViewContent
          role="group"
          aria-label="Alert content"
          className="min-h-9 border-t border-kb-line pt-2"
          onPointerDown={(event) => {
            // Restore editor focus before ProseMirror selects the clicked position.
            if (event.button === 0 && !editor.view.hasFocus()) editor.view.focus();
          }}
        />
      </ArticleAlert>
    </NodeViewWrapper>
  );
}

// The same width as the sm: classes that turn Add into an icon (lib/breakpoints.ts).
const smQuery = minWidthQuery("sm");

function subscribeSm(listener: () => void) {
  const query = window.matchMedia(smQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the window is narrower than sm, where Add tab and Add section show only their icon. */
function useBelowSm() {
  return useSyncExternalStore(subscribeSm, () => !window.matchMedia(smQuery).matches, () => false);
}

// How long the page must be still before a tooltip closed by its scrolling opens again.
const scrollSettleMs = 100;

/**
 * Props for an icon button's Tooltip and the Button inside it. React Aria closes a tooltip whenever
 * the page scrolls, including the scroll that brings a button reached with Tab into view, which
 * would leave a keyboard user looking at a bare icon. So when a scroll closes the tooltip while
 * the button still has keyboard focus, it opens again once the page is still. Escape, a press,
 * leaving the button and a pointer hover's scroll close it as before.
 */
function useTooltipThroughScroll(isDisabled = false) {
  const [isOpen, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const lastScroll = useRef(-Infinity);
  const pressed = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const onScroll = () => {
      lastScroll.current = performance.now();
    };
    // Capture, since the page and any scrolling box around the button close the tooltip.
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.clearTimeout(timer.current);
    };
  }, []);

  function onOpenChange(open: boolean) {
    window.clearTimeout(timer.current);
    setOpen(open);
    if (open) {
      pressed.current = false;
      return;
    }
    const closedAt = performance.now();
    const reopen = () => {
      if (performance.now() - lastScroll.current < scrollSettleMs) {
        timer.current = window.setTimeout(reopen, scrollSettleMs);
        return;
      }
      const button = ref.current;
      // Only a close that came with a scroll: Escape closes it without one.
      const closedByScroll = lastScroll.current >= closedAt - scrollSettleMs;
      if (closedByScroll && !pressed.current && button && document.activeElement === button && button.hasAttribute("data-focus-visible")) {
        setOpen(true);
      }
    };
    timer.current = window.setTimeout(reopen, scrollSettleMs);
  }

  return {
    tooltip: { isOpen: isOpen && !isDisabled, onOpenChange, isDisabled },
    button: {
      ref,
      onPressStart: () => {
        pressed.current = true;
      },
    },
  };
}

function GroupView({ editor, node, getPos, deleteNode }: NodeViewProps) {
  const type = node.type.name === "articleAccordion" ? "articleAccordion" : "articleTabs";
  const { heading, panelLabel, deleteLabel } = groups[type];
  const addLabel = `Add ${panelLabel.toLowerCase()}`;
  const iconOnly = useBelowSm();
  // The tooltip only names the button while its label is hidden.
  const addTooltip = useTooltipThroughScroll(!iconOnly);

  function addPanel() {
    const position = getPos();
    if (position === undefined || node.childCount >= maxPanels) return;
    editor.commands.insertContentAt(
      position + node.nodeSize - 1,
      articlePanel(type, node.childCount + 1),
      { updateSelection: false },
    );
  }

  return (
    <NodeViewWrapper className={nodePanel}>
      <div className={nodeToolbar} contentEditable={false}>
        <span className="font-bold">{heading}</span>
        <div className={nodeButtons}>
          <Tooltip delay={300} {...addTooltip.tooltip}>
            <Button
              {...addTooltip.button}
              type="button"
              variant="ghost"
              size="sm"
              className={addButton}
              isDisabled={node.childCount >= maxPanels}
              onPress={addPanel}
            >
              <PlusIcon aria-hidden="true" className="size-4 shrink-0" />
              <span className={addText}>{addLabel}</span>
            </Button>
            <Tooltip.Content>{addLabel}</Tooltip.Content>
          </Tooltip>
          <RemoveNodeButton label={deleteLabel} remove={deleteNode} />
        </div>
      </div>
      <NodeViewContent className="px-2.5 pb-2.5" />
    </NodeViewWrapper>
  );
}

function PanelView({ editor, node, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const labelId = useId();
  const type = node.type.name === "articleAccordionItem" ? "articleAccordion" : "articleTabs";
  const { panelLabel, titleAttribute, minPanels } = groups[type];
  const title = node.attrs[titleAttribute];
  const canRemove = useEditorState({
    editor,
    selector: ({ editor }) => {
      const position = getPos();
      return position !== undefined && position <= editor.state.doc.content.size
        && editor.state.doc.resolve(position).parent.childCount > minPanels;
    },
  });

  return (
    <NodeViewWrapper className="overflow-hidden rounded-lg border border-kb-line bg-background not-first:mt-2">
      <div className={nodeField} contentEditable={false}>
        <label htmlFor={labelId}>{panelLabel} title</label>
        <Input
          id={labelId}
          value={typeof title === "string" ? title : ""}
          maxLength={maxTitleLength}
          onChange={(event) => updateAttributes({ [titleAttribute]: event.target.value })}
          onKeyDown={preventFormSubmit}
        />
        <RemoveNodeButton label={`Remove ${panelLabel.toLowerCase()}`} remove={deleteNode} disabled={!canRemove} />
      </div>
      <NodeViewContent role="group" aria-label={`${panelLabel} content`} className="min-h-11 border-t border-kb-line px-3 pt-1.5 pb-2.5" />
    </NodeViewWrapper>
  );
}

function preventFormSubmit(event: React.KeyboardEvent) {
  if (event.key === "Enter") event.preventDefault();
}

function RemoveNodeButton({
  label,
  remove,
  disabled = false,
}: {
  label: string;
  remove: () => void;
  disabled?: boolean;
}) {
  const tooltip = useTooltipThroughScroll();
  return (
    // 44px on phones and touch screens, where a mis-tap on Remove costs the most. An icon alone, so
    // its name also shows in a tooltip on hover and keyboard focus, as on the admin tables' buttons.
    <Tooltip delay={300} {...tooltip.tooltip}>
      <Button
        {...tooltip.button}
        type="button"
        variant="ghost"
        size="sm"
        isIconOnly
        className="touch:size-11"
        isDisabled={disabled}
        aria-label={label}
        onPress={remove}
      >
        <TrashIcon aria-hidden="true" className="size-4 shrink-0" />
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

export const EditorArticleImage = ArticleImage.extend({
  addNodeView: () => ReactNodeViewRenderer(ImageView),
});

export const EditorArticleAlert = ArticleAlertNode.extend({
  addNodeView: () => ReactNodeViewRenderer(AlertView),
});

export const EditorArticleTabs = ArticleTabs.extend({
  addNodeView: () => ReactNodeViewRenderer(GroupView),
});

export const EditorArticleTab = ArticleTab.extend({
  addNodeView: () => ReactNodeViewRenderer(PanelView),
});

export const EditorArticleAccordion = ArticleAccordion.extend({
  addNodeView: () => ReactNodeViewRenderer(GroupView),
});

export const EditorArticleAccordionItem = ArticleAccordionItem.extend({
  addNodeView: () => ReactNodeViewRenderer(PanelView),
});
