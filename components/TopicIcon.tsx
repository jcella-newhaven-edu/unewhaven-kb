import { defaultTopicIcon, isTopicIcon, topicIcons } from "@/lib/topic-icons";

/**
 * A topic's icon, hidden from screen readers. drawing picks Heroicons' drawing for the size it is
 * shown at: "outline" (the default) at 20px and up, "mini" at 16px to 20px, "micro" at 16px and
 * below. className sets the size.
 */
export default function TopicIcon({ icon, className, drawing = "outline" }: {
  icon?: string | null;
  className?: string;
  drawing?: "outline" | "mini" | "micro";
}) {
  const name = isTopicIcon(icon) ? icon : defaultTopicIcon;
  const icons = topicIcons[name];
  const Icon = drawing === "mini" ? icons.mini : drawing === "micro" ? icons.micro : icons.component;

  return <Icon aria-hidden="true" className={className} />;
}
