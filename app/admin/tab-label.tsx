// The label of an admin tab (adminStyles.tab): the admin menu and the Articles page's status tabs.
// The current tab's label is bold, so it's marked by its weight as well as its fill and colour. A
// hidden bold copy under every label reserves the bold width, so the tabs don't shift when another
// one becomes current. The copy is invisible, so screen readers and find in page skip it.
export function TabLabel({ children, current }: { children: string; current: boolean }) {
  return (
    <span className="inline-grid justify-items-center">
      <span className={`col-start-1 row-start-1${current ? " font-bold" : ""}`}>{children}</span>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-bold">{children}</span>
    </span>
  );
}
