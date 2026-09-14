import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import calendar from "dayjs/plugin/calendar";

dayjs.extend(relativeTime);
dayjs.extend(calendar);

export function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  return dayjs(iso).format("MMM D, YYYY");
}
export function fmtTime(iso?: string | null): string {
  if (!iso) return "";
  return dayjs(iso).format("h:mm A");
}
export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "";
  return dayjs(iso).format("MMM D · h:mm A");
}
export function fromNow(iso?: string | null): string {
  if (!iso) return "";
  return dayjs(iso).fromNow();
}

// Live countdown label for auto-approval, e.g. "1h 43m" / "12m" / "any moment".
export function remainingLabel(iso?: string | null): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "any moment";
  const mins = Math.floor(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// "Overdue by 2 hours" / "Overdue by 3 days". Empty if not past.
export function overdueLabel(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms <= 0) return "";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `Overdue by ${Math.max(mins, 1)} minute${mins === 1 ? "" : "s"}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Overdue by ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `Overdue by ${days} day${days === 1 ? "" : "s"}`;
}

export function calendarLabel(iso?: string | null): string {
  if (!iso) return "";
  return dayjs(iso).calendar(undefined, {
    sameDay: "[Today] h:mm A",
    nextDay: "[Tomorrow] h:mm A",
    nextWeek: "dddd h:mm A",
    lastDay: "[Yesterday]",
    lastWeek: "[Last] dddd",
    sameElse: "MMM D · h:mm A",
  });
}

// Quick "when" chips -> ISO
export function quickWhen(kind: "today_evening" | "tomorrow_morning" | "tomorrow_evening" | "next_week" | "in_2_hours"): string {
  const now = dayjs();
  switch (kind) {
    case "in_2_hours":
      return now.add(2, "hour").toISOString();
    case "today_evening":
      return now.hour(18).minute(0).second(0).toISOString();
    case "tomorrow_morning":
      return now.add(1, "day").hour(9).minute(0).second(0).toISOString();
    case "tomorrow_evening":
      return now.add(1, "day").hour(18).minute(0).second(0).toISOString();
    case "next_week":
      return now.add(7, "day").hour(9).minute(0).second(0).toISOString();
  }
}
