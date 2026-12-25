import { browseFocus } from "../browse-styles";

const focusOutline = browseFocus;

export const adminStyles = {
  primaryLink: `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-center text-sm font-semibold text-accent-foreground hover:bg-accent/90 [&_svg]:size-4 [&_svg]:shrink-0 ${focusOutline}`,
  backLink: `justify-self-start text-sm font-semibold text-link underline underline-offset-4 ${focusOutline}`,
  emptyResults: "grid gap-2 px-4 py-6 text-kb-muted",
  notice: "mb-5 max-w-3xl rounded-lg border border-kb-line bg-kb-highlight px-3.5 py-3 text-sm font-semibold text-kb-heading",
  directory: "rounded-xl border border-kb-line bg-background",
  rowDetail: "mt-0.5 block text-[0.8125rem] font-normal text-kb-muted",
  rowLink: `justify-self-start wrap-anywhere text-[0.9375rem] font-semibold text-kb-heading hover:text-link hover:underline hover:underline-offset-4 ${focusOutline}`,
  detailsPanel: "min-w-0 rounded-xl border border-kb-line bg-kb-panel p-4 [&_h2]:mb-3 [&_h2]:text-[0.9375rem] [&_h2]:font-semibold [&_h2]:text-kb-heading [&_dl]:grid [&_dl]:gap-2.5 [&_dt]:text-xs [&_dt]:text-kb-muted [&_dd]:wrap-anywhere [&_dd]:text-sm [&_dd]:text-kb-heading",
  // A tab in a row of tabs on a --kb-panel track: the admin menu and the Articles page's status
  // tabs. The current one (aria-current="page") is a raised pill like HeroUI's selected tab: its
  // tab indicator's fill (white in light, a lighter grey in dark) and shadow, heading-coloured text,
  // and an edge in --kb-control-line all round, so it stands out from the track at 3:1 in both
  // themes without relying on colour. There's no line under it. The other tabs have a transparent
  // edge, so they're the same size, and only they get the hover tint, so a hovered tab can't look
  // current. Add layout and a focus outline where it's used.
  tab: "rounded-md border border-transparent px-[calc(0.7rem-1px)] py-[calc(0.4rem-1px)] text-sm font-semibold text-kb-muted not-aria-[current=page]:hover:bg-kb-hover not-aria-[current=page]:hover:text-kb-heading aria-[current=page]:border-kb-control-line aria-[current=page]:bg-segment aria-[current=page]:text-kb-heading aria-[current=page]:shadow-surface",
  form: "grid max-w-3xl gap-4",
  fields: "grid min-w-0 gap-4 rounded-xl border border-kb-line p-4 sm:p-6",
  // content-start keeps the label and control together at the top when a field beside it is
  // taller. Labels are bold: <label>s, plain spans used as labels, and HeroUI's Label, which is a
  // <span data-slot="label"> inside a Select. Hints (HeroUI's Description) and errors are normal
  // weight, at the size and colour of the editor's other hints.
  field: "grid min-w-0 content-start gap-1.5 text-kb-heading [&>label]:text-sm [&>label]:font-semibold [&>span:not([data-slot])]:text-sm [&>span:not([data-slot])]:font-semibold [&>[data-slot=label]]:text-sm [&>[data-slot=label]]:font-semibold [&>[data-slot=description]]:text-[0.8125rem] [&>[data-slot=description]]:leading-normal [&>[data-slot=description]]:text-kb-muted [&>[data-slot=field-error]]:text-[0.8125rem] [&>select]:min-w-0 [&>select]:w-full [&>select]:rounded-lg [&>select]:border [&>select]:border-kb-line [&>select]:bg-kb-panel [&>select]:px-3 [&>select]:py-2.5 [&>select]:text-sm [&>select:focus-visible]:outline-2 [&>select:focus-visible]:outline-offset-2 [&>select:focus-visible]:outline-focus",
  slug: "grid min-w-0 gap-1.5 text-kb-heading [&_span]:text-sm [&_span]:font-semibold [&_a]:wrap-anywhere [&_a]:text-sm [&_a]:font-semibold [&_a]:text-link [&_a]:underline [&_a]:underline-offset-4 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-focus",
  fieldPair: "grid grid-cols-1 gap-4 min-[42rem]:grid-cols-2",
  error: "text-[0.8125rem] text-danger",
  // overflow-clip rounds the corners without becoming a scroll container, so the toolbar can stick.
  // Unlike overflow-hidden it doesn't let the grid shrink the box, hence min-w-0.
  editor: "min-w-0 overflow-clip rounded-[0.625rem] border border-kb-line",
  editorLoading: "min-h-52 px-4 py-3.5 leading-relaxed text-kb-muted",
  // The toolbar and the link or image panel under it stick under the site header together while
  // the body scrolls, so a panel opens next to the button that opened it. The panels scroll on
  // their own if they're taller than the room left on the screen.
  toolbarArea: "sticky top-(--kb-header-height) z-10",
  toolbarPanels: "max-h-[calc(100dvh-var(--kb-header-height)-8rem)] overflow-y-auto overscroll-contain scrollbar-thin",
  // On phones the toolbar is one row that scrolls sideways, shaded at each end while buttons are
  // hidden past it (toolbarEdge); arrow keys and Tab still move along it, and keyboard focus
  // scrolls the button into view, clear of the shades.
  toolbar: "flex w-full flex-wrap gap-1 border-b border-kb-line bg-kb-panel p-1.5 max-[42rem]:flex-nowrap max-[42rem]:overflow-x-auto max-[42rem]:overscroll-x-contain max-[42rem]:scroll-px-8 max-[42rem]:scrollbar-thin max-[42rem]:[&>*]:flex-none [&_button[aria-pressed=true]]:bg-kb-highlight [&_button[aria-pressed=true]]:text-kb-heading",
  // The shade at each end of the phone toolbar while buttons are hidden past it: a see-through
  // tint, like an article table's end shade, so it shows over a gap between button groups and a
  // half-hidden button still shows through it. It stops above the toolbar's bottom border. Scroll
  // padding on the toolbar keeps a button that gets keyboard focus clear of it.
  toolbarEdge: "pointer-events-none absolute top-0 bottom-px w-5 from-[color-mix(in_srgb,var(--kb-heading)_18%,transparent)] to-transparent opacity-0 motion-safe:transition-opacity",
  linkPanel: "grid gap-1.5 border-b border-kb-line bg-kb-panel p-2.5 text-sm",
  linkControls: "flex flex-wrap items-center gap-1.5 [&_input]:min-w-40 [&_input]:flex-1",
  formActions: "flex flex-wrap items-center gap-4",
  deleteArea: "border-t border-kb-line pt-3",
  deleteDialog: "[&_p_strong]:wrap-anywhere",
  // Every button at the end of an admin table row shares one outlined style: a 1px edge in
  // --kb-control-line (at least 3:1 on the row, the hover tint and the table header, in both themes),
  // heading-coloured icon and text (at least 12:1), no fill and a tint on hover. 32px tall, 44px on
  // phone cards. Add rowActionIcon for the frequent icon-only actions (Edit, Mark reviewed, Move to
  // trash, Delete topic), which also need a RowActionTooltip so the name shows on hover, or
  // rowActionText for the rarer ones with a label (End now, Delete alert, Restore, Delete
  // permanently). Pair with a HeroUI outline Button or with rowActionLinkFocus on a link. Danger
  // actions turn red only on hover and focus (red text on the row would pass, but a table full of
  // red buttons shouts), and their icon or label says what they do, so colour is never the only cue.
  rowAction: "inline-flex h-8 min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-kb-control-line text-kb-heading hover:bg-kb-hover max-[52rem]:h-11 [&_svg]:size-4",
  rowActionIcon: "w-8 p-0 max-[52rem]:w-11",
  rowActionText: "px-3 text-sm font-semibold",
  rowActionDanger: "hover:border-danger-soft-foreground! hover:bg-danger-soft! hover:text-danger-soft-foreground! focus-visible:border-danger-soft-foreground! focus-visible:bg-danger-soft! focus-visible:text-danger-soft-foreground!",
  // The same ring HeroUI buttons draw on keyboard focus.
  rowActionLinkFocus: "outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-focus",
} as const;

export const adminTable = {
  table: "w-full table-fixed border-separate border-spacing-0 text-sm max-[52rem]:block",
  head: "max-[52rem]:sr-only",
  column: "bg-kb-panel px-4 py-3 text-start text-[0.8125rem] font-semibold text-kb-muted",
  body: "max-[52rem]:block",
  row: "max-[52rem]:grid max-[52rem]:grid-cols-2 max-[52rem]:gap-x-3.5 max-[52rem]:gap-y-2 max-[52rem]:px-4 max-[52rem]:py-3.5 max-[52rem]:not-first:border-t max-[52rem]:border-kb-line",
  name: "wrap-anywhere border-t align-top border-kb-line px-4 py-3 text-start max-[52rem]:col-span-full max-[52rem]:border-0 max-[52rem]:p-0",
  // Hidden on phone cards, which show only the details that matter most.
  phoneHidden: "max-[52rem]:hidden",
  // The row's buttons: a full-width row at the end of a phone card, without a label.
  actions: "border-t border-kb-line px-4 py-3 text-start align-top max-[52rem]:col-span-full max-[52rem]:border-0 max-[52rem]:p-0",
  // Top-aligned, so a button whose form shows an error under it doesn't push the others down.
  actionList: "-my-1.5 flex flex-wrap items-start gap-1.5 max-[52rem]:my-0 max-[52rem]:gap-2",
  // On phone cards each cell is labelled from its data-label.
  cell: "wrap-anywhere border-t border-kb-line px-4 py-3 text-start align-top text-kb-heading max-[52rem]:border-0 max-[52rem]:p-0 max-[52rem]:before:mb-0.5 max-[52rem]:before:block max-[52rem]:before:text-xs max-[52rem]:before:text-kb-muted max-[52rem]:before:content-[attr(data-label)]",
  // A cell whose content names itself, like the status chips: no label on phone cards.
  plainCell: "wrap-anywhere border-t border-kb-line px-4 py-3 text-start align-top text-kb-heading max-[52rem]:border-0 max-[52rem]:p-0",
} as const;
