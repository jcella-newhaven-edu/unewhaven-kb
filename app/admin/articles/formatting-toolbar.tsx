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
} from "@heroicons/react/24/outline";
import { Button, Dropdown, Input, ToggleButton, Toolbar, Tooltip } from "@heroui/react";
import type { JSONContent } from "@tiptap/core";
import { useEditorState, type Editor } from "@tiptap/react";
import { articleTableMaxColumns, validHref } from "@/lib/admin/validation";
import AdminFeedback from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { articlePanel, type ArticlePanelGroup } from "./editor-nodes";
import type { ImageRequest, UploadNotice } from "./image-files";
import ImagePanel from "./image-panel";
import { useScrollEdges } from "../use-scroll-edges";

const textStyles = [
  { id: "paragraph", label: "Paragraph" },
  { id: "heading-2", label: "Heading 2" },
  { id: "heading-3", label: "Heading 3" },
] as const;

const toolbarGroup = "flex items-center gap-0.5";
const groupSeparators = "min-[32rem]:[&>div+div]:ms-[0.15rem] min-[32rem]:[&>div+div]:border-s min-[32rem]:[&>div+div]:border-kb-line min-[32rem]:[&>div+div]:ps-[0.35rem]";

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
  const linkOpen = link !== null;
  const imagePanelOpen = imageOpen || !!imageRequest;

  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);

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
    <div className={adminStyles.toolbarArea}>
      {/* On phones the row scrolls sideways; a shade at each end shows while buttons are hidden
          past it. The shades sit outside the toolbar, so they don't scroll with it. */}
      <div className="relative" data-before={toolbarEdges.before || undefined} data-more={toolbarEdges.more || undefined}>
        <Toolbar ref={toolbarRef} className={`${adminStyles.toolbar} ${groupSeparators}`} aria-label="Article formatting">
          <div className={toolbarGroup}>
            <Dropdown>
              <Dropdown.Trigger
                className="inline-flex min-h-8 min-w-24 items-center justify-between gap-[0.4rem] rounded-md px-2 text-[0.8125rem] font-[650] text-kb-heading hover:bg-kb-hover focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus data-[open]:bg-kb-hover"
                type="button"
                aria-label={`Text style: ${textStyle.label}`}
              >
                {textStyle.label}
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Dropdown.Trigger>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu
                  aria-label="Text style"
                  selectionMode="single"
                  selectedKeys={[textStyle.id]}
                  onAction={changeTextStyle}
                >
                  {textStyles.map(({ id, label }) => (
                    <Dropdown.Item key={id} id={id} textValue={label}>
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

          <div className={toolbarGroup} role="group" aria-label="Insert content">
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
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
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                isDisabled={blockInsertDisabled}
                aria-label="Insert image"
                aria-expanded={imagePanelOpen}
                aria-controls={imagePanelOpen ? imagePanelId : undefined}
                onPress={() => {
                  if (imagePanelOpen) closeImagePanel();
                  else {
                    setLink(null);
                    setLinkError(false);
                    setImageOpen(true);
                  }
                }}
              >
                <PhotoIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Insert image</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                isDisabled={blockInsertDisabled || active.insideAlert}
                aria-label="Insert alert"
                onPress={() => insertBlock({ type: "articleAlert", content: [{ type: "paragraph" }] })}
              >
                <InformationCircleIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Insert alert</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                isDisabled={blockInsertDisabled || active.insidePanelGroup}
                aria-label="Insert tabs"
                onPress={() => insertPanelGroup("articleTabs")}
              >
                <RectangleStackIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Insert tabs</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                isDisabled={blockInsertDisabled || active.insidePanelGroup}
                aria-label="Insert accordion"
                onPress={() => insertPanelGroup("articleAccordion")}
              >
                <QueueListIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Insert accordion</Tooltip.Content>
            </Tooltip>
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
                isDisabled={blockInsertDisabled}
                aria-label="Insert table"
                onPress={insertTable}
              >
                <TableCellsIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Insert table</Tooltip.Content>
            </Tooltip>
          </div>
          <div className={toolbarGroup}>
            <Dropdown>
              <Dropdown.Trigger
                className="inline-flex min-h-8 items-center gap-[0.4rem] rounded-md px-2 text-[0.8125rem] font-[650] text-kb-heading hover:bg-kb-hover focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[open]:bg-kb-hover"
                type="button"
                aria-label="Table options"
                isDisabled={!active.insideTable}
              >
                {/* Short, so the toolbar fits on one row on a laptop. */}
                Table
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Dropdown.Trigger>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu aria-label="Table options" disabledKeys={disabledTableActions} onAction={runTableAction}>
                  {tableActions.map(({ id, label }) => (
                    <Dropdown.Item key={id} id={id} textValue={label} variant={id === "delete-table" ? "danger" : undefined}>
                      {label}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>
          <div className={toolbarGroup} role="group" aria-label="History">
            <Tooltip delay={300}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                isIconOnly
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
                isDisabled={!active.canRedo}
                aria-label="Redo"
                onPress={() => editor.chain().focus().redo().run()}
              >
                <ArrowUturnRightIcon aria-hidden="true" className="size-4 shrink-0" />
              </Button>
              <Tooltip.Content>Redo</Tooltip.Content>
            </Tooltip>
          </div>
        </Toolbar>
        <span aria-hidden="true" className={`${adminStyles.toolbarEdge} start-0 bg-linear-to-r in-data-[before]:opacity-100 rtl:bg-linear-to-l`} />
        <span aria-hidden="true" className={`${adminStyles.toolbarEdge} end-0 bg-linear-to-l in-data-[more]:opacity-100 rtl:bg-linear-to-r`} />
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
