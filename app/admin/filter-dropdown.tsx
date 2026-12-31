import { Button, Dropdown } from "@heroui/react";
import { ChevronDownIcon } from "@heroicons/react/16/solid";
import { adminStyles } from "./admin-styles";

export type FilterChoice = { value: string; label: string; href: string };

/**
 * A list filter as a menu of links: a HeroUI Dropdown whose button says "Owner: All owners", and
 * whose items each open the list with that choice. The menu holds the current choice as its single
 * selection, so it's checked (role=menuitemradio, aria-checked), ticked and bold; choosing an item
 * still follows its link.
 * The filter lives in the address, so the list can be shared and the Back button undoes a choice.
 * The Articles list's Owner and Audience filters; long names wrap rather than widen the menu.
 */
export default function FilterDropdown({
  name,
  menuLabel,
  choices,
  selected,
}: {
  /** The filter's name, before its value on the button: "Owner". */
  name: string;
  /** The menu's name for screen readers: "Filter by owner". */
  menuLabel: string;
  choices: readonly FilterChoice[];
  selected: string;
}) {
  const current = choices.find(({ value }) => value === selected) ?? choices[0];
  return (
    <Dropdown>
      <Button type="button" variant="secondary" size="sm" className={adminStyles.filterTrigger}>
        <span className="truncate">{name}: {current?.label}</span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
      </Button>
      <Dropdown.Popover className="min-w-48 max-w-[min(20rem,calc(100vw-2rem))]">
        <Dropdown.Menu
          aria-label={menuLabel}
          selectionMode="single"
          selectedKeys={current ? [current.value] : []}
          className="max-h-64 overflow-y-auto"
        >
          {choices.map(({ value, label, href }) => (
            <Dropdown.Item
              key={value}
              id={value}
              href={href}
              textValue={label}
              className={adminStyles.filterItem}
            >
              {label}
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
