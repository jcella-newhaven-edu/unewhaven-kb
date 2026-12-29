"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  BoldIcon,
  ChatBubbleBottomCenterTextIcon,
  ChevronDownIcon,
  CodeBracketIcon,
  InformationCircleIcon,
  ItalicIcon,
  LinkIcon,
  ListBulletIcon,
  NumberedListIcon,
  PhotoIcon,
  QueueListIcon,
  RectangleStackIcon,
  StrikethroughIcon,
  TableCellsIcon,
  UnderlineIcon,
} from "@heroicons/react/20/solid";
import { Button, Dropdown, Input, Label, ToggleButton, Toolbar, Tooltip } from "@heroui/react";
import type { JSONContent } from "@tiptap/core";
import { useEditorState, type Editor } from "@tiptap/react";
import { articleTableMaxColumns, validHref } from "@/lib/admin/validation";
import AdminFeedback from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { articlePanel, type ArticlePanelGroup } from "./editor-nodes";
import type { ImageRequest, UploadNotice } from "./image-files";
import ImagePanel from "./image-panel";
import ScrollShade, { useScrollEdges } from "@/components/ScrollShade";

const textStyles = [
  { id: "paragraph", label: "Paragraph" },
  { id: "heading-2", label: "Heading 2" },
  { id: "heading-3", label: "Heading 3" },
] as const;

const toolbarGroup = "flex items-center gap-0.5";
/** The CSS variable the editor's box gets with the sticky toolbar area's height. */
export const toolbarHeight = "--kb-editor-toolbar-height";
// A line between groups, from phone width up.
const groupSeparators = "phone:[&>div+div]:border-s phone:[&>div+div]:border-kb-line phone:[&>div+div]:ps-1.5";
// HeroUI's ghost buttons, as pills: 32px, and 44px on phones and touch screens (the site's rule),
// where the row scrolls sideways so the extra width costs nothing.
const iconButton = "touch:size-11";
// The menu buttons (Text style, Insert, Table): bold heading-coloured labels, shaded while open.
const menuButton = "gap-1.5 px-2.5 font-bold text-kb-heading aria-expanded:bg-kb-hover touch:h-11";
const menuItem = "touch:min-h-11";

/** The blocks the Insert menu adds at the cursor. */
const insertActions = [
  { id: "image", label: "Image", icon: PhotoIcon },
  { id: "alert", label: "Alert", icon: InformationCircleIcon },
  { id: "tabs", label: "Tabs", icon: RectangleStackIcon },
  { id: "accordion", label: "Accordion", icon: QueueListIcon },
  { id: "table", label: "Table", icon: TableCellsIcon },
] as const;
type InsertAction = (typeof insertActions)[number]["id"];

type FormatCommand = {
  label: string;
  icon: typeof BoldIcon;
  pressed: boolean;
  disabled?: boolean;
  run: () => boolean;
};

const tableActions = [
  { id: "add-row-before", label: "Add row above" },
  { id: "add-row-after", label: "Add row below" },
  { id: "add-column-before", label: "Add column left" },
  { id: "add-column-after", label: "Add column right" },
  { id: "delete-row", label: "Delete row" },
  { id: "delete-column", label: "Delete column" },
  { id: "toggle-header-row", label: "Toggle header row" },
  { id: "delete-table", label: "Delete table" },
] as const;
type TableAction = (typeof tableActions)[number]["id"];

function tableColumns(editor: Editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "table") return node.firstChild?.childCount ?? 0;
  }
  return 0;
}

function selectionInside(editor: Editor, ...nodeTypes: string[]) {
  const { $to } = editor.state.selection;
  for (let depth = $to.depth; depth > 0; depth -= 1) {
    if (nodeTypes.includes($to.node(depth).type.name)) return true;
  }
  return false;
}

export default function FormattingToolbar({
  editor,
  imageRequest = null,
  onImageRequestDone = () => {},
  onUploadChange,
  uploadNotice,
}: {
  editor: Editor;
  /** An image pasted or dropped into the body, which opens the image panel for its alt text. */
  imageRequest?: ImageRequest | null;
  onImageRequestDone?: () => void;
  onUploadChange: (uploading: boolean) => void;
  /** Shown and announced by the image panel while it uploads, such as why another image was ignored. */
  uploadNotice?: UploadNotice;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const linkId = useId();
  const imagePanelId = `${linkId}-image`;
  const linkInput = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarEdges = useScrollEdges(toolbarRef);
  const areaRef = useRef<HTMLDivElement>(null);
  const linkOpen = link !== null;
  const imagePanelOpen = imageOpen || !!imageRequest;

  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);

  // The sticky area's height (the toolbar, and any link or image panel open under it), as
  // --kb-editor-toolbar-height on the editor's box, so controls in the body that get focus scroll
  // clear of it (editor.tsx).
  useEffect(() => {
    const area = areaRef.current;
    const box = area?.parentElement;
    if (!area || !box) return;
    const measure = () => box.style.setProperty(toolbarHeight, `${area.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(area);
    return () => {
      observer?.disconnect();
      box.style.removeProperty(toolbarHeight);
    };
  }, []);

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading2: editor.isActive("heading", { level: 2 }),
      heading3: editor.isActive("heading", { level: 3 }),
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      blockquote: editor.isActive("blockquote"),
      codeBlock: editor.isActive("codeBlock"),
      insidePanelGroup: selectionInside(editor, "articleTabs", "articleAccordion"),
      insideAlert: selectionInside(editor, "articleAlert"),
      insideTable: selectionInside(editor, "table"),
      tableColumns: tableColumns(editor),
      canAddRow: editor.can().addRowAfter(),
      canDeleteRow: editor.can().deleteRow(),
      canDeleteColumn: editor.can().deleteColumn(),
      canToggleHeaderRow: editor.can().toggleHeaderRow(),
      link: editor.isActive("link"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const textStyle = active.heading2 ? textStyles[1] : active.heading3 ? textStyles[2] : textStyles[0];
  const marks: FormatCommand[] = [
    { label: "Bold", icon: BoldIcon, pressed: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: "Italic", icon: ItalicIcon, pressed: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: "Underline", icon: UnderlineIcon, pressed: active.underline, run: () => editor.chain().focus().toggleUnderline().run() },
    { label: "Strikethrough", icon: StrikethroughIcon, pressed: active.strike, run: () => editor.chain().focus().toggleStrike().run() },
  ];
  // Table cells hold paragraphs only.
  const blocks: FormatCommand[] = [
    { label: "Bulleted list", icon: ListBulletIcon, pressed: active.bulletList, disabled: active.insideTable, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: "Numbered list", icon: NumberedListIcon, pressed: active.orderedList, disabled: active.insideTable, run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: "Quote", icon: ChatBubbleBottomCenterTextIcon, pressed: active.blockquote, disabled: active.insideTable, run: () => editor.chain().focus().toggleBlockquote().run() },
    { label: "Code block", icon: CodeBracketIcon, pressed: active.codeBlock, disabled: active.insideTable, run: () => editor.chain().focus().toggleCodeBlock().run() },
  ];
  const blockInsertDisabled = active.codeBlock || active.insideTable;
  const canAddColumn = active.insideTable && active.tableColumns < articleTableMaxColumns;
  const disabledTableActions = tableActions.map(({ id }) => id).filter((id) => {
    switch (id) {
      case "add-row-before":
      case "add-row-after":
        return !active.canAddRow;
      case "add-column-before":
      case "add-column-after":
        return !canAddColumn;
      case "delete-row":
        return !active.canDeleteRow;
      case "delete-column":
        return !active.canDeleteColumn;
      case "toggle-header-row":
        return !active.canToggleHeaderRow;
      case "delete-table":
        return !active.insideTable;
    }
  });
  const linkLabel = active.link ? "Edit link" : "Add link";
  // Code blocks and table cells hold text only; an alert can't hold another alert, nor a tab or
  // accordion section another tab set or accordion.
  const disabledInserts = insertActions.map(({ id }) => id).filter((id) => {
    switch (id) {
      case "alert":
        return blockInsertDisabled || active.insideAlert;
      case "tabs":
      case "accordion":
        return blockInsertDisabled || active.insidePanelGroup;
      default:
        return blockInsertDisabled;
    }
  });

  function changeTextStyle(key: React.Key) {
    const chain = editor.chain().focus();
    switch (key) {
      case "paragraph":
        chain.setParagraph().run();
        break;
      case "heading-2":
        chain.setHeading({ level: 2 }).run();
        break;
      case "heading-3":
        chain.setHeading({ level: 3 }).run();
        break;
    }
  }

  function closeLinkPanel() {
    setLink(null);
    setLinkError(false);
    editor.commands.focus();
  }

  function hideImagePanel() {
    setImageOpen(false);
    if (imageRequest) onImageRequestDone();
  }

  function closeImagePanel() {
    hideImagePanel();
    editor.commands.focus();
  }

  function insertBlock(block: JSONContent) {
    setLink(null);
    setLinkError(false);
    hideImagePanel();
    editor.chain().focus().insertContentAt(editor.state.selection.to, block).run();
  }

  function insertTable() {
    setLink(null);
    setLinkError(false);
    hideImagePanel();
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }

  function runTableAction(key: React.Key) {
    const chain = editor.chain().focus();
    switch (key as TableAction) {
      case "add-row-before":
        chain.addRowBefore().run();
        break;
      case "add-row-after":
        chain.addRowAfter().run();
        break;
      case "add-column-before":
        chain.addColumnBefore().run();
        break;
      case "add-column-after":
        chain.addColumnAfter().run();
        break;
      case "delete-row":
        chain.deleteRow().run();
        break;
      case "delete-column":
        chain.deleteColumn().run();
        break;
      case "toggle-header-row":
        chain.toggleHeaderRow().run();
        break;
      case "delete-table":
        chain.deleteTable().run();
        break;
    }
  }

  function insert(key: React.Key) {
    switch (key as InsertAction) {
      case "image":
        setLink(null);
        setLinkError(false);
        setImageOpen(true);
        break;
      case "alert":
        insertBlock({ type: "articleAlert", content: [{ type: "paragraph" }] });
        break;
      case "tabs":
        insertPanelGroup("articleTabs");
        break;
      case "accordion":
        insertPanelGroup("articleAccordion");
        break;
      case "table":
        insertTable();
        break;
    }
  }

  function insertPanelGroup(type: ArticlePanelGroup) {
    insertBlock({
      type,
      content: [articlePanel(type, 1), articlePanel(type, 2)],
    });
  }

  function applyLink() {
    const href = link?.trim() ?? "";
    if (!validHref(href)) {
      setLinkError(true);
      return;
    }

    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.extendMarkRange("link").setLink({ href }).run();
    }
    closeLinkPanel();
  }

  return (
    <div ref={areaRef} className={adminStyles.toolbarArea}>
      {/* On phones the row scrolls sideways; a shade at each end shows while buttons are hidden
          past it. The shades sit outside the toolbar, so they don't scroll with it. */}
      <div className="group/scroll relative" data-before={toolbarEdges.before || undefined} data-more={toolbarEdges.more || undefined}>
        <Toolbar ref={toolbarRef} className={`${adminStyles.toolbar} ${groupSeparators}`} aria-label="Article formatting">
          {/* First, as in most editors, so on a narrow screen the end of the row that scrolls out of
              view is the Table menu, which is only used inside a table. */}
          <div className={toolbarGroup} role="group" aria-label="History">
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                className={iconButton}
                isDisabled={!active.canUndo}
                aria-label="Undo"
                onPress={() => editor.chain().focus().undo().run()}
              >
                <ArrowUturnLeftIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Undo</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                className={iconButton}
                isDisabled={!active.canRedo}
                aria-label="Redo"
                onPress={() => editor.chain().focus().redo().run()}
              >
                <ArrowUturnRightIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Redo</Tooltip.Content>
            </Tooltip>
          </div>
          <div className={toolbarGroup}>
            <Dropdown>
              <Button variant="ghost" size="sm" type="button" className={`${menuButton} min-w-24 justify-between`} aria-label={`Text style: ${textStyle.label}`}>
                {textStyle.label}
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu
                  aria-label="Text style"
                  selectionMode="single"
                  selectedKeys={[textStyle.id]}
                  onAction={changeTextStyle}
                >
                  {textStyles.map(({ id, label }) => (
                    <Dropdown.Item key={id} id={id} textValue={label} className={menuItem}>
                      {label}
                      <Dropdown.ItemIndicator />
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>

          <ToggleGroup label="Text formatting" commands={marks} />
          <ToggleGroup label="Lists and blocks" commands={blocks} />

          {/* Link stays a button of its own: it marks text and opens the link panel. The blocks are
              one menu, so the toolbar fits on one row on a laptop. */}
          <div className={toolbarGroup} role="group" aria-label="Insert content">
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                className={iconButton}
                isDisabled={active.codeBlock}
                aria-label={linkLabel}
                aria-expanded={linkOpen}
                aria-controls={linkOpen ? `${linkId}-panel` : undefined}
                onPress={() => {
                  if (linkOpen) closeLinkPanel();
                  else {
                    hideImagePanel();
                    setLink(editor.getAttributes("link").href ?? "");
                  }
                }}
              >
                <LinkIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>{linkLabel}</Tooltip.Content>
            </Tooltip>
            <Dropdown>
              <Button variant="ghost" size="sm" type="button" className={menuButton} isDisabled={blockInsertDisabled}>
                Insert
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu aria-label="Insert" disabledKeys={disabledInserts} onAction={insert}>
                  {insertActions.map(({ id, label, icon: Icon }) => (
                    <Dropdown.Item key={id} id={id} textValue={label} className={menuItem}>
                      <Icon aria-hidden="true" className="size-4 shrink-0 text-kb-muted" />
                      <Label>{label}</Label>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
          <div className={toolbarGroup}>
            <Dropdown>
              <Button variant="ghost" size="sm" type="button" className={menuButton} aria-label="Table options" isDisabled={!active.insideTable}>
                Table
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu aria-label="Table options" disabledKeys={disabledTableActions} onAction={runTableAction}>
                  {tableActions.map(({ id, label }) => (
                    <Dropdown.Item key={id} id={id} textValue={label} className={menuItem} variant={id === "delete-table" ? "danger" : undefined}>
                      {label}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
        </Toolbar>
        {/* Stopping above the toolbar's bottom border. */}
        <ScrollShade side="start" className="bottom-px" />
        <ScrollShade side="end" className="bottom-px" />
      </div>

      {(imagePanelOpen || link !== null) && (
        <div className={adminStyles.toolbarPanels}>
          {imagePanelOpen && (
            <ImagePanel
              key={imageRequest ? `request-${imageRequest.id}` : "toolbar"}
              editor={editor}
              id={imagePanelId}
              request={imageRequest}
              onClose={closeImagePanel}
              onUploadChange={onUploadChange}
              uploadNotice={uploadNotice}
            />
          )}
          {link !== null && (
            <div id={`${linkId}-panel`} className={adminStyles.linkPanel}>
              <label htmlFor={linkId}>Link URL</label>
              <div className={adminStyles.linkControls}>
                <Input
                  ref={linkInput}
                  id={linkId}
                  value={link}
                  inputMode="url"
                  spellCheck={false}
                  aria-invalid={linkError || undefined}
                  aria-describedby={linkError ? `${linkId}-error` : undefined}
                  onChange={(event) => {
                    setLink(event.target.value);
                    setLinkError(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      applyLink();
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      closeLinkPanel();
                    }
                  }}
                />
                <Button size="sm" type="button" variant="secondary" onPress={applyLink}>Apply</Button>
                {active.link && (
                  <Button size="sm" type="button" variant="ghost" onPress={() => {
                    editor.chain().focus().extendMarkRange("link").unsetLink().run();
                    closeLinkPanel();
                  }}>Remove link</Button>
                )}
                <Button size="sm" type="button" variant="ghost" onPress={closeLinkPanel}>Cancel</Button>
              </div>
              {linkError && <AdminFeedback id={`${linkId}-error`} status="danger">Enter a valid web, email, or site link.</AdminFeedback>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ToggleGroup({ label, commands }: { label: string; commands: FormatCommand[] }) {
  return (
    <div className={toolbarGroup} role="group" aria-label={label}>
      {commands.map(({ label, icon: Icon, pressed, disabled = false, run }) => (
        <Tooltip key={label} delay={300}>
          <ToggleButton
            size="sm"
            isIconOnly
            variant="ghost"
            className={iconButton}
            aria-label={label}
            isSelected={pressed}
            isDisabled={disabled}
            onChange={run}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
          </ToggleButton>
          <Tooltip.Content>{label}</Tooltip.Content>
        </Tooltip>
      ))}
    </div>
  );
}
