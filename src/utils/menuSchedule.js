export const MENU_DAYS = [
  { value: "MONDAY", label: "Monday" },
  { value: "TUESDAY", label: "Tuesday" },
  { value: "WEDNESDAY", label: "Wednesday" },
  { value: "THURSDAY", label: "Thursday" },
  { value: "FRIDAY", label: "Friday" },
  { value: "SATURDAY", label: "Saturday" },
  { value: "SUNDAY", label: "Sunday" },
];

export const ALL_MENU_DAYS = MENU_DAYS.map((day) => day.value);

export function formatMenuClock(value) {
  const [hourText, minuteText] = String(value || "").split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (Number.isNaN(hour) || Number.isNaN(minute)) {
    return value || "—";
  }
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function formatMenuDays(days) {
  if (!days || days.length === 0) return "No days selected";
  if (days.length === MENU_DAYS.length) return "every day";
  return MENU_DAYS.filter((day) => days.includes(day.value))
    .map((day) => day.label)
    .join(", ");
}
