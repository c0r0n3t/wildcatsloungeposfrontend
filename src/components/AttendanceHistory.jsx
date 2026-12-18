import { useCallback, useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import DatePicker from "./DatePicker";

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatDuration = (record, today) => {
  if (!record.timeIn) return "—";
  const start = toMinutes(record.timeIn);
  let end;
  if (record.timeOut) {
    end = toMinutes(record.timeOut);
  } else if (record.attendanceDate === today) {
    end = currentMinutes();
  } else {
    return "—";
  }
  const total = Math.max(0, end - start);
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
};

export default function AttendanceHistory() {
  const today = getTodayIso();
  const [date, setDate] = useState(today);
  const [records, setRecords] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const data = await posApi.getAttendanceHistory(date, date);
      setRecords(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Time In / Time Out History</h2>
          <span className="muted">
            {records.length} record{records.length === 1 ? "" : "s"} for{" "}
            {formatDate(date)}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={load}
          disabled={busy}
        >
          {busy ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="counter-toolbar">
        <div className="field">
          <span>Date</span>
          <DatePicker value={date} onChange={setDate} maxDate={today} />
        </div>
      </div>

      {busy && records.length === 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3].map((i) => (
                <tr key={i}>
                  <td><div className="skeleton-block" style={{ width: "100px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "60px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "70px", height: "20px" }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : records.length === 0 ? (
        <div className="panel empty-state">
          No time in / time out records for this date range.
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id}>
                  <td>
                    <strong>{record.staffName}</strong>
                  </td>
                  <td>{formatClock(record.timeIn)}</td>
                  <td>{formatClock(record.timeOut)}</td>
                  <td>{formatDuration(record, today)}</td>
                  <td>
                    <span
                      className={`badge ${record.timeOut ? "info" : "success"}`}
                    >
                      {record.timeOut ? "Completed" : "Timed in"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
