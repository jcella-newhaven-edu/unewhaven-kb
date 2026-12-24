import { siteTimeParts } from "@/lib/date-format";

/** A moment on an admin page, in Connecticut time. It can wrap after the day, never inside the time. */
export default function SiteTime({ date, seconds = false }: { date: Date; seconds?: boolean }) {
  const { day, time } = siteTimeParts(date, { seconds });
  return (
    <time dateTime={date.toISOString()}>
      {day && `${day} `}
      <span className="whitespace-nowrap">{time}</span>
    </time>
  );
}
