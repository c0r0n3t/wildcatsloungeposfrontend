import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { posApi } from "../api/posApi";
import FilterSelect from "./FilterSelect";

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const toIsoDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getRange = (mode, selectedDate) => {
  const selected = new Date(`${selectedDate}T00:00:00`);
  if (mode === "day") {
    return {
      start: selectedDate,
      end: selectedDate,
      label: formatDate(selectedDate),
      noun: "day",
    };
  }
  if (mode === "month") {
    const start = new Date(selected.getFullYear(), selected.getMonth(), 1);
    const end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      label: selected.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      }),
      noun: "month",
    };
  }
  const day = selected.getDay();
  const diff = selected.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(selected.getFullYear(), selected.getMonth(), diff);
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  return {
    start: toIsoDate(monday),
    end: toIsoDate(friday),
    label: `${formatDate(toIsoDate(monday))} - ${formatDate(toIsoDate(friday))}`,
    noun: "week",
  };
};

const toMinutes = (value) => {
  if (!value) return 0;
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};

const currentMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

const formatClock = (value) => String(value || "").slice(0, 5) || "—";

const formatDate = (iso) => {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const formatDateWithYear = (iso) => {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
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

const formatHours = (minutes) => {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  return `${hours}h ${String(total % 60).padStart(2, "0")}m`;
};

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

export default function StaffSummary() {
  const [rangeMode, setRangeMode] = useState("week");
  const [date, setDate] = useState(getTodayIso);
  const [records, setRecords] = useState([]);
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => {
    const selected = new Date(`${getTodayIso()}T00:00:00`);
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const calendarRef = useRef(null);

  const range = useMemo(() => getRange(rangeMode, date), [date, rangeMode]);
  const calendarDays = useMemo(() => getCalendarDays(viewMonth), [viewMonth]);
  const selectedDate = useMemo(() => new Date(`${date}T00:00:00`), [date]);
  const rangeStart = useMemo(() => new Date(`${range.start}T00:00:00`), [range.start]);
  const rangeEnd = useMemo(() => new Date(`${range.end}T00:00:00`), [range.end]);
  const todayDate = useMemo(() => new Date(`${getTodayIso()}T00:00:00`), [tick]);
  const triggerLabel = rangeMode === "day" ? formatDateWithYear(date) : range.label;

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const [attendanceData, orderData] = await Promise.all([
        posApi.getAttendanceHistory(range.start, range.end),
        posApi.getOrders(),
      ]);
      setRecords(attendanceData || []);
      setOrders(orderData || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);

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
      setViewMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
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
    setDate(toIsoDate(day));
    setCalendarOpen(false);
  };

  const chooseMonth = (monthIndex) => {
    setDate(toIsoDate(new Date(viewMonth.getFullYear(), monthIndex, 1)));
    setCalendarOpen(false);
  };

  const rows = useMemo(() => {
    const grouped = new Map();
    const getRow = (staffName) => {
      const name = String(staffName || "").trim();
      const key = name.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, {
          staffName: name,
          minutes: 0,
          days: new Set(),
          punches: 0,
          accepted: 0,
        });
      }
      return grouped.get(key);
    };

    records.forEach((record) => {
      if (!record.staffName) return;
      const start = toMinutes(record.timeIn);
      const end = record.timeOut
        ? toMinutes(record.timeOut)
        : record.attendanceDate === getTodayIso()
          ? currentMinutes()
          : start;
      const minutes = Math.max(0, end - start);
      const current = getRow(record.staffName);
      current.minutes += minutes;
      current.days.add(record.attendanceDate);
      current.punches += 1;
    });

    orders.forEach((order) => {
      const createdDate = String(order.createdAt || "").slice(0, 10);
      if (!createdDate || createdDate < range.start || createdDate > range.end) {
        return;
      }
      const status = String(order.status || "").toUpperCase();
      if (
        ["PAID", "READY", "COMPLETED"].includes(status) &&
        order.staff1
      ) {
        const current = getRow(order.staff1);
        current.accepted += 1;
      }
      if (
        ["READY", "COMPLETED"].includes(status) &&
        order.staff2
      ) {
        const current = getRow(order.staff2);
        current.accepted += 1;
      }
    });

    return Array.from(grouped.values())
      .map((row) => ({ ...row, days: row.days.size }))
      .sort((a, b) =>
        String(a.staffName).localeCompare(String(b.staffName))
      );
  }, [records, orders, range, tick]);

  const totals = useMemo(() => {
    const totalMinutes = rows.reduce((sum, row) => sum + row.minutes, 0);
    return {
      staff: rows.length,
      total: totalMinutes,
      accepted: rows.reduce((sum, row) => sum + row.accepted, 0),
    };
  }, [rows]);

  return (
    <section className="panel staff-summary-panel">
      <div className="section-heading">
        <h2>Staff Summary</h2>
        <span className="muted">{range.label}</span>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="counter-toolbar">
        <div className="field">
          <span>Filter</span>
          <FilterSelect
            value={rangeMode}
            onChange={setRangeMode}
            options={[
              { value: "day", label: "Day of" },
              { value: "week", label: "Week of" },
              { value: "month", label: "Month of" },
            ]}
          />
        </div>
        <div className="field">
          <span>
            {rangeMode === "day"
              ? "Date"
              : rangeMode === "month"
                ? "Month Of"
                : "Week Of"}
          </span>
          <div className="date-picker" ref={calendarRef}>
            <button
              type="button"
              className="date-picker-trigger"
              onClick={toggleCalendar}
              aria-haspopup="dialog"
              aria-expanded={calendarOpen}
            >
              <span>{triggerLabel}</span>
              <span className="date-picker-chevron" aria-hidden="true">
                ▾
              </span>
            </button>
            {calendarOpen && (
              <div
                className="date-picker-popover"
                role="dialog"
                aria-label={rangeMode === "month" ? "Choose month" : "Choose date"}
              >
                {rangeMode === "month" ? (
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
                        const classNames = [
                          "date-picker-month",
                          viewMonth.getFullYear() === selectedDate.getFullYear() &&
                          index === selectedDate.getMonth()
                            ? "selected"
                            : "",
                          viewMonth.getFullYear() === todayDate.getFullYear() &&
                          index === todayDate.getMonth()
                            ? "today"
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return (
                          <button
                            key={label}
                            type="button"
                            className={classNames}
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
                              day >= rangeStart && day <= rangeEnd ? "in-range" : "",
                              isSameDay(day, selectedDate) ? "selected" : "",
                              isSameDay(day, todayDate) ? "today" : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={() => chooseDate(day)}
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
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={load}
          disabled={busy}
        >
          {busy ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="staff-summary-cards">
        <div className="staff-summary-card">
          <span>Staff Rendered</span>
          <strong>{totals.staff}</strong>
        </div>
        <div className="staff-summary-card">
          <span>Total Hours</span>
          <strong>{formatHours(totals.total)}</strong>
        </div>
        <div className="staff-summary-card">
          <span>Orders Accepted</span>
          <strong>{totals.accepted}</strong>
        </div>
      </div>

      {busy && rows.length === 0 ? (
        <div className="table-wrap">
          <table className="data-table staff-summary-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Days Present</th>
                <th>Time Records</th>
                <th>Orders Accepted</th>
                <th>Rendered Hours</th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3].map((i) => (
                <tr key={i}>
                  <td><div className="skeleton-block" style={{ width: "100px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "40px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "40px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "40px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "80px", height: "20px" }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : rows.length === 0 ? (
        <div className="panel empty-state">
          No attendance records for this {range.noun}.
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table staff-summary-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Days Present</th>
                <th>Time Records</th>
                <th>Orders Accepted</th>
                <th>Rendered Hours</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.staffName}>
                  <td>{row.staffName}</td>
                  <td>{row.days}</td>
                  <td>{row.punches}</td>
                  <td>{row.accepted}</td>
                  <td>
                    <strong>{formatHours(row.minutes)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="muted staff-summary-note">
        Hours are calculated from each recorded time in and time out. An open
        record from today is counted up to the current time. Orders accepted
        counts paid, notified, and completed orders credited to staff.
      </p>
    </section>
  );
}
