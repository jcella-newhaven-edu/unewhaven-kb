import { linkButton } from "@/components/button-styles";
import { browseStyles } from "../browse-styles";

export const adminStyles = {
  // An admin page's title (AdminHeader, the sign-in card and the admin error page).
  pageTitle: `m-0 ${browseStyles.headingText}`,
  // The card that stands in for a page: the sign-in card and the admin error page.
  messageCard: "grid w-full max-w-xl justify-items-start gap-4 rounded-card border border-kb-line bg-kb-panel p-5 text-kb-muted sm:p-8",
  // A card beside or in a form: the editor's Publication, Article settings and Review schedule
  // cards and a review request.
  card: "grid min-w-0 rounded-card border border-kb-line bg-kb-panel p-4.5",
  // A hint under a field or a group of choices, and a group's legend over its choices (Audience,
  // Type, Additional topics, a guide picker).
  hint: "text-sm leading-normal text-kb-muted",
  legend: "pb-1.5 text-sm font-bold text-kb-heading",
  // A HeroUI Radio's or Checkbox's row (its .Content, the part to tap): 44px tall below the table
  // layout and on touch screens. Radio and Checkbox get mt-0 to drop HeroUI's gap between rows.
  choice: "items-center gap-2.5 py-1 text-sm font-normal leading-snug text-kb-heading wrap-anywhere max-table:min-h-11 touch:min-h-11",
  // A link that does a page's main thing (New article, Sign in with Microsoft): HeroUI's primary
  // pill button, the same as Save and Publish, 44px tall on phones and touch screens.
  primaryLink: linkButton({ variant: "primary" }),
  // A text link in a sentence or a notice. textAction is the same link standing on its own (Cancel,
  // Clear search, Clear filters, Newer activity), 44px tall on phones and touch screens.
  backLink: `justify-self-start text-sm font-semibold text-link underline underline-offset-4 kb-focus`,
  textAction: `inline-flex items-center justify-self-start text-sm font-semibold text-link underline underline-offset-4 touch:min-h-11 kb-focus`,
  // A heading over a card or panel on an admin page (the editor's Publication, Article settings and
  // Review schedule cards, review requests, existing synonym groups), and one over a table inside a
  // bordered list (Service alerts' groups, the feedback report's tables).
  sectionHeading: "text-lg font-bold tracking-tight text-kb-heading",
  // Every admin dialog's title (HeroUI's Modal.Heading and AlertDialog.Heading): the card heading's
  // size and weight, so a title never looks lighter than the subheadings inside its dialog.
  dialogHeading: "text-lg font-bold tracking-tight text-kb-heading",
  tableHeading: "border-b border-kb-line px-4 py-3 text-md font-semibold text-kb-heading",
  emptyResults: "grid gap-2 px-4 py-6 text-kb-muted",
  directory: "rounded-xl border border-kb-line bg-background",
  rowDetail: "mt-0.5 block text-sm font-normal text-kb-muted",
  // A row's title link. On phones and touch screens its padding makes it 44px tall to tap, and the
  // negative margin keeps the lines where they were. relative lifts it over the plain-text details
  // under it (rowDetail), which would otherwise take taps on its bottom padding.
  rowLink: `relative justify-self-start wrap-anywhere text-md font-semibold text-kb-heading hover:text-link hover:underline hover:underline-offset-4 touch:-my-3 touch:py-3 kb-focus`,
  detailsPanel: "min-w-0 rounded-xl border border-kb-line bg-kb-panel p-4 [&_h2]:mb-3 [&_h2]:text-md [&_h2]:font-semibold [&_h2]:text-kb-heading [&_dl]:grid [&_dl]:gap-2.5 [&_dt]:text-xs [&_dt]:text-kb-muted [&_dd]:wrap-anywhere [&_dd]:text-sm [&_dd]:text-kb-heading",
  // A tab in a row of tabs on a --kb-panel track: the Articles page's status tabs. The current one
  // (aria-current="true": the tabs filter one page, and the admin menu's Articles link is the
  // current page) looks like HeroUI's selected tab: its indicator's fill (white in light, a lighter
  // grey in dark) and shadow, with no outline and no line under it. Its label is also bold
  // (BoldSafeLabel) and heading-coloured, so it isn't marked by the faint fill alone. Only the other tabs
  // get the hover tint, so a hovered tab can't look current. 44px tall on phones and touch screens.
  // 10px each side, so all five fit beside the expanded admin menu at 1024px.
  tab: "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold whitespace-nowrap text-kb-muted touch:min-h-11 not-aria-[current=true]:hover:bg-kb-hover not-aria-[current=true]:hover:text-kb-heading aria-[current=true]:bg-segment aria-[current=true]:text-kb-heading aria-[current=true]:shadow-surface kb-focus-inset",
  // The buttons that open a list's filter and sort menus (HeroUI's secondary Button, with an edge),
  // and the items in those menus. 44px tall below the table layout, where they're in the phone
  // filters, and on touch screens.
  filterTrigger: "min-w-0 max-w-full border border-kb-line bg-kb-panel max-table:min-h-11 touch:min-h-11",
  filterItem: "whitespace-normal wrap-anywhere data-[selected=true]:font-semibold max-table:min-h-11 touch:min-h-11",
  form: "grid max-w-3xl gap-4",
  fields: "grid min-w-0 gap-4 rounded-xl border border-kb-line p-4 sm:p-6",
  // content-start keeps the label and control together at the top when a field beside it is
  // taller. Labels are bold: <label>s, plain spans used as labels, and HeroUI's Label, which is a
  // <span data-slot="label"> inside a Select. Hints (HeroUI's Description) and errors are normal
  // weight, at the size and colour of the editor's other hints.
  field: "grid min-w-0 content-start gap-1.5 text-kb-heading [&>label]:text-sm [&>label]:font-semibold [&>span:not([data-slot])]:text-sm [&>span:not([data-slot])]:font-semibold [&>[data-slot=label]]:text-sm [&>[data-slot=label]]:font-semibold [&>[data-slot=description]]:text-sm [&>[data-slot=description]]:leading-normal [&>[data-slot=description]]:text-kb-muted [&>[data-slot=field-error]]:text-sm [&>select]:min-h-10 [&>select]:min-w-0 [&>select]:w-full [&>select]:rounded-field [&>select]:border [&>select]:border-field-border [&>select]:bg-field [&>select]:px-3 [&>select]:py-2 [&>select]:text-sm touch:[&>select]:min-h-11 [&>select:focus-visible]:outline-2 [&>select:focus-visible]:outline-offset-2 [&>select:focus-visible]:outline-focus",
  // A page's address shown as a link (a topic's or a getting started group's URL) under its label.
  // The link is 44px tall on phones and touch screens, like textAction.
  slug: "grid min-w-0 gap-1.5 text-kb-heading [&_span]:text-sm [&_span]:font-semibold [&_a]:justify-self-start [&_a]:wrap-anywhere [&_a]:text-sm [&_a]:font-semibold [&_a]:text-link [&_a]:underline [&_a]:underline-offset-4 touch:[&_a]:inline-flex touch:[&_a]:min-h-11 touch:[&_a]:items-center [&_a]:kb-focus",
  fieldPair: "grid grid-cols-1 gap-4 sm:grid-cols-2",
  // A native file picker (Import file, an image upload) in a field's box, its Choose file button
  // drawn like HeroUI's small outline pill. The whole box opens the picker; it's 40px tall like
  // the other fields, 44px on phones and touch screens. Native, so it keeps its label, drag and
  // drop and the chosen file's name.
  fileInput: "min-w-0 w-full max-w-full rounded-field border border-field-border bg-field p-1 text-sm text-kb-heading file:me-3 file:h-7.5 file:cursor-pointer file:rounded-full file:border file:border-solid file:border-kb-control-line file:bg-transparent file:px-3 file:font-medium file:text-kb-heading hover:file:bg-kb-hover touch:file:h-8.5 kb-focus",
  error: "text-sm text-danger",
  // overflow-clip rounds the corners without becoming a scroll container, so the toolbar can stick.
  // Unlike overflow-hidden it doesn't let the grid shrink the box, hence min-w-0.
  editor: "min-w-0 overflow-clip rounded-field border border-kb-line",
  editorLoading: "min-h-52 px-4 py-3.5 leading-relaxed text-kb-muted",
  // The toolbar and the link or image panel under it stick under the site header together while
  // the body scrolls, so a panel opens next to the button that opened it. The panels scroll on
  // their own if they're taller than the room left on the screen.
  toolbarArea: "sticky top-(--kb-header-height) z-(--kb-z-toolbar)",
  toolbarPanels: "max-h-[calc(100dvh-var(--kb-header-height)-8rem)] overflow-y-auto overscroll-contain scrollbar-thin",
  // The toolbar is always one row, so it never grows to cover more of the body. It fits on a
  // laptop; narrower, it scrolls sideways, shaded at each end while buttons are hidden past it
  // (ScrollShade); arrow keys and Tab still move along it, and keyboard focus scrolls the button
  // into view, clear of the shades.
  toolbar: "flex w-full gap-1 overflow-x-auto overscroll-x-contain scroll-px-8 scrollbar-thin border-b border-kb-line bg-kb-panel p-1.5 *:flex-none [&_button[aria-pressed=true]]:bg-kb-highlight [&_button[aria-pressed=true]]:text-kb-heading",
  linkPanel: "grid gap-1.5 border-b border-kb-line bg-kb-panel p-2.5 text-sm",
  // The link field and its buttons, each button 44px tall on phones and touch screens (the field already is).
  linkControls: "flex flex-wrap items-center gap-1.5 [&_input]:min-w-40 [&_input]:flex-1 touch:[&>button]:min-h-11",
  // A form's Save and Cancel: each 44px tall on phones and touch screens.
  formActions: "flex flex-wrap items-center gap-4 touch:*:min-h-11",
  deleteArea: "border-t border-kb-line pt-3",
  deleteDialog: "[&_p_strong]:wrap-anywhere",
  // Every button at the end of an admin table row shares one outlined style: HeroUI's pill shape (a
  // circle for an icon alone), a 1px edge in --kb-control-line (at least 3:1 on the row, the hover
  // tint and the table header, in both themes), heading-coloured icon and text (at least 12:1), no
  // fill and a tint on hover. 32px tall; 44px on phone cards (below the table layout) and on touch
  // screens. Add rowActionIcon for the icon-only ones (More actions on Articles, Edit and Delete
  // topic on Topics, the getting started and guide pickers' Move up, Move down and Remove, and the
  // Columns menu's Narrower and Wider), which also need an IconTooltip (icon-tooltip.tsx) so the
  // name shows on hover, or rowActionText for the ones with a label (Edit on Articles, End now,
  // Delete, Restore, Delete permanently). Pair with a HeroUI outline Button or with
  // rowActionLinkFocus on a link. Danger
  // actions add rowActionDanger (globals.css), which turns them red only on hover and keyboard focus
  // (red text on the row would pass, but a table full of red buttons shouts); their icon or label
  // says what they do, so colour is never the only cue.
  rowAction: "inline-flex h-8 min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-full border border-kb-control-line text-kb-heading hover:bg-kb-hover max-table:h-11 touch:h-11 [&_svg]:size-4",
  rowActionIcon: "w-8 p-0 max-table:w-11 touch:w-11",
  rowActionText: "px-3 text-sm font-semibold",
  rowActionDanger: "row-action-danger",
  // The same ring HeroUI buttons draw on keyboard focus.
  rowActionLinkFocus: "outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-focus",
} as const;

export const adminTable = {
  table: "w-full table-fixed border-separate border-spacing-0 text-sm max-table:block",
  head: "max-table:sr-only",
  column: "bg-kb-panel px-4 py-3 text-start text-sm font-semibold text-kb-muted",
  body: "max-table:block",
  row: "max-table:grid max-table:grid-cols-2 max-table:gap-x-3.5 max-table:gap-y-2 max-table:px-4 max-table:py-3.5 max-table:not-first:border-t max-table:border-kb-line",
  name: "wrap-anywhere border-t align-top border-kb-line px-4 py-3 text-start max-table:col-span-full max-table:border-0 max-table:p-0",
  // Hidden on phone cards, which show only the details that matter most.
  phoneHidden: "max-table:hidden",
  // The row's buttons: a full-width row at the end of a phone card, without a label.
  actions: "border-t border-kb-line px-4 py-3 text-start align-top max-table:col-span-full max-table:border-0 max-table:p-0",
  // Top-aligned, so a button whose form shows an error under it doesn't push the others down.
  actionList: "-my-1.5 flex flex-wrap items-start gap-1.5 max-table:my-0 max-table:gap-2",
  // On phone cards each cell is labelled from its data-label.
  cell: "wrap-anywhere border-t border-kb-line px-4 py-3 text-start align-top text-kb-heading max-table:border-0 max-table:p-0 max-table:before:mb-0.5 max-table:before:block max-table:before:text-xs max-table:before:text-kb-muted max-table:before:content-[attr(data-label)]",
  // A cell whose content names itself, like the status chips: no label on phone cards.
  plainCell: "wrap-anywhere border-t border-kb-line px-4 py-3 text-start align-top text-kb-heading max-table:border-0 max-table:p-0",
} as const;
