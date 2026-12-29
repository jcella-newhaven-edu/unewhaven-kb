import {
  AcademicCapIcon,
  BookOpenIcon,
  BuildingOffice2Icon,
  ChatBubbleLeftRightIcon,
  CloudIcon,
  ComputerDesktopIcon,
  DevicePhoneMobileIcon,
  EnvelopeIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  KeyIcon,
  LifebuoyIcon,
  LockClosedIcon,
  PrinterIcon,
  ShieldCheckIcon,
  UsersIcon,
  WifiIcon,
  WrenchScrewdriverIcon,
} from "@heroicons/react/24/outline";
import {
  AcademicCapIcon as AcademicCapMiniIcon,
  BookOpenIcon as BookOpenMiniIcon,
  BuildingOffice2Icon as BuildingOffice2MiniIcon,
  ChatBubbleLeftRightIcon as ChatBubbleLeftRightMiniIcon,
  CloudIcon as CloudMiniIcon,
  ComputerDesktopIcon as ComputerDesktopMiniIcon,
  DevicePhoneMobileIcon as DevicePhoneMobileMiniIcon,
  EnvelopeIcon as EnvelopeMiniIcon,
  FolderOpenIcon as FolderOpenMiniIcon,
  GlobeAltIcon as GlobeAltMiniIcon,
  KeyIcon as KeyMiniIcon,
  LifebuoyIcon as LifebuoyMiniIcon,
  LockClosedIcon as LockClosedMiniIcon,
  PrinterIcon as PrinterMiniIcon,
  ShieldCheckIcon as ShieldCheckMiniIcon,
  UsersIcon as UsersMiniIcon,
  WifiIcon as WifiMiniIcon,
  WrenchScrewdriverIcon as WrenchScrewdriverMiniIcon,
} from "@heroicons/react/20/solid";
import {
  AcademicCapIcon as AcademicCapMicroIcon,
  BookOpenIcon as BookOpenMicroIcon,
  BuildingOffice2Icon as BuildingOffice2MicroIcon,
  ChatBubbleLeftRightIcon as ChatBubbleLeftRightMicroIcon,
  CloudIcon as CloudMicroIcon,
  ComputerDesktopIcon as ComputerDesktopMicroIcon,
  DevicePhoneMobileIcon as DevicePhoneMobileMicroIcon,
  EnvelopeIcon as EnvelopeMicroIcon,
  FolderOpenIcon as FolderOpenMicroIcon,
  GlobeAltIcon as GlobeAltMicroIcon,
  KeyIcon as KeyMicroIcon,
  LifebuoyIcon as LifebuoyMicroIcon,
  LockClosedIcon as LockClosedMicroIcon,
  PrinterIcon as PrinterMicroIcon,
  ShieldCheckIcon as ShieldCheckMicroIcon,
  UsersIcon as UsersMicroIcon,
  WifiIcon as WifiMicroIcon,
  WrenchScrewdriverIcon as WrenchScrewdriverMicroIcon,
} from "@heroicons/react/16/solid";

export const defaultTopicIcon = "book-open";

/**
 * Each topic's icon in Heroicons' three drawings, each made for its own size: component, the 24px
 * outline, for 20px and up; mini, the 20px solid, for 16px to 20px; micro, the 16px solid, for 16px
 * and below, where the outline's strokes would thin to a pixel.
 */
export const topicIcons = {
  "book-open": { label: "Open book", component: BookOpenIcon, mini: BookOpenMiniIcon, micro: BookOpenMicroIcon },
  "academic-cap": { label: "Graduation cap", component: AcademicCapIcon, mini: AcademicCapMiniIcon, micro: AcademicCapMicroIcon },
  "building-office": { label: "Campus building", component: BuildingOffice2Icon, mini: BuildingOffice2MiniIcon, micro: BuildingOffice2MicroIcon },
  "chat": { label: "Chat bubbles", component: ChatBubbleLeftRightIcon, mini: ChatBubbleLeftRightMiniIcon, micro: ChatBubbleLeftRightMicroIcon },
  "cloud": { label: "Cloud", component: CloudIcon, mini: CloudMiniIcon, micro: CloudMicroIcon },
  "computer-desktop": { label: "Computer", component: ComputerDesktopIcon, mini: ComputerDesktopMiniIcon, micro: ComputerDesktopMicroIcon },
  "device-phone-mobile": { label: "Mobile phone", component: DevicePhoneMobileIcon, mini: DevicePhoneMobileMiniIcon, micro: DevicePhoneMobileMicroIcon },
  "envelope": { label: "Envelope", component: EnvelopeIcon, mini: EnvelopeMiniIcon, micro: EnvelopeMicroIcon },
  "folder-open": { label: "Folder", component: FolderOpenIcon, mini: FolderOpenMiniIcon, micro: FolderOpenMicroIcon },
  "globe": { label: "Globe", component: GlobeAltIcon, mini: GlobeAltMiniIcon, micro: GlobeAltMicroIcon },
  "key": { label: "Key", component: KeyIcon, mini: KeyMiniIcon, micro: KeyMicroIcon },
  "lifebuoy": { label: "Life ring", component: LifebuoyIcon, mini: LifebuoyMiniIcon, micro: LifebuoyMicroIcon },
  "lock-closed": { label: "Lock", component: LockClosedIcon, mini: LockClosedMiniIcon, micro: LockClosedMicroIcon },
  "printer": { label: "Printer", component: PrinterIcon, mini: PrinterMiniIcon, micro: PrinterMicroIcon },
  "shield-check": { label: "Shield", component: ShieldCheckIcon, mini: ShieldCheckMiniIcon, micro: ShieldCheckMicroIcon },
  "users": { label: "People", component: UsersIcon, mini: UsersMiniIcon, micro: UsersMicroIcon },
  "wifi": { label: "Wi-Fi", component: WifiIcon, mini: WifiMiniIcon, micro: WifiMicroIcon },
  "wrench-screwdriver": { label: "Tools", component: WrenchScrewdriverIcon, mini: WrenchScrewdriverMiniIcon, micro: WrenchScrewdriverMicroIcon },
};

export type TopicIconName = keyof typeof topicIcons;

export const topicIconOptions = (Object.keys(topicIcons) as TopicIconName[]).map((id) => ({
  id,
  label: topicIcons[id].label,
}));

export function isTopicIcon(value: unknown): value is TopicIconName {
  return typeof value === "string" && Object.hasOwn(topicIcons, value);
}
