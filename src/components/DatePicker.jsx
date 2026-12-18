import { useEffect, useMemo, useRef, useState } from "react";

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const toIsoDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getCalendarDays = (viewMonth) => {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const leading = (firstDay + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: leading }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(new Date(year, month, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
};

const isSameDay = (left, right) =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate();

const isSameMonth = (left, right) =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth();

export default function DatePicker({
  value,
  onChange,
  maxDate = "",
  ariaLabel = "Choose date",
  mode = "day",
  triggerLabel = "",
  rangeStart = "",
  rangeEnd = "",
}) {
  const selectedDate = useMemo(() => new Date(`${value}T00:00:00`), [value]);
  const max = useMemo(
    () => (maxDate ? new Date(`${maxDate}T00:00:00`) : null),
    [maxDate]
  );
  const rangeStartDate = useMemo(
    () => (rangeStart ? new Date(`${rangeStart}T00:00:00`) : selectedDate),
    [rangeStart, selectedDate]
  );
  const rangeEndDate = useMemo(
    () => (rangeEnd ? new Date(`${rangeEnd}T00:00:00`) : selectedDate),
    [rangeEnd, selectedDate]
  );
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(
    () => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
  );
  const calendarRef = useRef(null);
  const calendarDays = useMemo(() => getCalendarDays(viewMonth), [viewMonth]);
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    if (!calendarOpen) return;
    const handlePointerDown = (event) => {
      if (calendarRef.current && !calendarRef.current.contains(event.target)) {
        setCalendarOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setCalendarOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [calendarOpen]);

  const toggleCalendar = () => {
    if (!calendarOpen) {
      setViewMonth(
        new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
      );
    }
    setCalendarOpen((open) => !open);
  };

  const moveMonth = (offset) => {
    setViewMonth(
      (current) => new Date(current.getFullYear(), current.getMonth() + offset, 1)
    );
  };

  const moveYear = (offset) => {
    setViewMonth(
      (current) => new Date(current.getFullYear() + offset, current.getMonth(), 1)
    );
  };

  const chooseDate = (day) => {
    onChange(toIsoDate(day));
    setCalendarOpen(false);
  };

  const chooseMonth = (monthIndex) => {
    onChange(toIsoDate(new Date(viewMonth.getFullYear(), monthIndex, 1)));
    setCalendarOpen(false);
  };

  const displayLabel =
    triggerLabel ||
    selectedDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  return (
    <div className="date-picker" ref={calendarRef}>
      <button
        type="button"
        className="date-picker-trigger"
        onClick={toggleCalendar}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={calendarOpen}
      >
        <span>{displayLabel}</span>
        <span className="date-picker-chevron" aria-hidden="true">
          &#9662;
        </span>
      </button>
      {calendarOpen && (
        <div className="date-picker-popover" role="dialog" aria-label={ariaLabel}>
          {mode === "month" ? (
            <>
              <div className="date-picker-head">
                <button
                  type="button"
                  className="date-picker-nav"
                  onClick={() => moveYear(-1)}
                  aria-label="Previous year"
                >
                  &lsaquo;
                </button>
                <strong>{viewMonth.getFullYear()}</strong>
                <button
                  type="button"
                  className="date-picker-nav"
                  onClick={() => moveYear(1)}
                  aria-label="Next year"
                >
                  &rsaquo;
                </button>
              </div>
              <div className="date-picker-month-grid">
                {MONTH_LABELS.map((label, index) => {
                  const monthDate = new Date(
                    viewMonth.getFullYear(),
                    index,
                    1
                  );
                  return (
                    <button
                      key={label}
                      type="button"
                      className={[
                        "date-picker-month",
                        isSameMonth(monthDate, selectedDate) ? "selected" : "",
                        isSameMonth(monthDate, today) ? "today" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => chooseMonth(index)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="date-picker-head">
                <button
                  type="button"
                  className="date-picker-nav"
                  onClick={() => moveMonth(-1)}
                  aria-label="Previous month"
                >
                  &lsaquo;
                </button>
                <strong>
                  {viewMonth.toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  })}
                </strong>
                <button
                  type="button"
                  className="date-picker-nav"
                  onClick={() => moveMonth(1)}
                  aria-label="Next month"
                >
                  &rsaquo;
                </button>
              </div>
              <div className="date-picker-weekdays">
                {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div className="date-picker-grid">
                {calendarDays.map((day, index) =>
                  day ? (
                    <button
                      key={toIsoDate(day)}
                      type="button"
                      className={[
                        "date-picker-day",
                        day >= rangeStartDate && day <= rangeEndDate
                          ? "in-range"
                          : "",
                        isSameDay(day, selectedDate) ? "selected" : "",
                        isSameDay(day, today) ? "today" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => chooseDate(day)}
                      disabled={Boolean(max && day > max)}
                    >
                      {day.getDate()}
                    </button>
                  ) : (
                    <span key={`empty-${index}`} className="date-picker-empty" />
                  )
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
