import { useCallback, useEffect, useMemo, useState } from "react";
import { posApi } from "../api/posApi";
import { subscribeToServerEvents } from "../api/serverEvents";
import {
  getScheduledStaffNames,
  isCover,
  isOvertime,
} from "../utils/staffStatus";
import Toast, { ToastContainer } from "./Toast";

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getWeekDates = (selectedDate) => {
  const selected = new Date(`${selectedDate}T00:00:00`);
  const day = selected.getDay();
  const diff = selected.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(selected.getFullYear(), selected.getMonth(), diff);
  return Array.from({ length: 5 }, (_, index) => {
    const current = new Date(monday);
    current.setDate(monday.getDate() + index);
    const y = current.getFullYear();
    const m = String(current.getMonth() + 1).padStart(2, "0");
    const d = String(current.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  });
};

const toMinutes = (value) => {
  if (!value) return 0;
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};

const formatClock = (value) => String(value || "").slice(0, 5) || "-";

const formatDuration = (timeIn, timeOut) => {
  if (!timeIn) return "-";
  const end = timeOut ? toMinutes(timeOut) : Math.floor(Date.now() / 60000) % 1440;
  const minutes = Math.max(0, end - toMinutes(timeIn));
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
};

const sameName = (left, right) =>
  String(left || "").trim().toLowerCase() ===
  String(right || "").trim().toLowerCase();

const NOTIFICATION_MS = 4000;
const LAST_NAME_KEY = "pos_staff_name";

export default function AttendancePanel({
  todayShifts = [],
  attendanceRecords = [],
}) {
  const today = getTodayIso();
  const [staffName, setStaffName] = useState(
    () => localStorage.getItem(LAST_NAME_KEY) || ""
  );
  const [pin, setPin] = useState("");
  const [shifts, setShifts] = useState(todayShifts || []);
  const [records, setRecords] = useState(attendanceRecords || []);
  const [loading, setLoading] = useState(
    (!todayShifts || todayShifts.length === 0) &&
      (!attendanceRecords || attendanceRecords.length === 0)
  );
  const [error, setError] = useState("");
  const [errorKey, setErrorKey] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeKey, setNoticeKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [pinError, setPinError] = useState(false);
  const [pinShake, setPinShake] = useState(0);

  const showError = (message) => {
    setError(message);
    setErrorKey((value) => value + 1);
  };

  const showNotice = (message) => {
    setNotice(message);
    setNoticeKey((value) => value + 1);
  };

  useEffect(() => {
    if (!error) return undefined;
    const timer = setTimeout(() => {
      setError("");
      setPinError(false);
    }, NOTIFICATION_MS);
    return () => clearTimeout(timer);
  }, [error, errorKey]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => {
      setNotice("");
    }, NOTIFICATION_MS);
    return () => clearTimeout(timer);
  }, [notice, noticeKey]);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      const week = getWeekDates(today);
      const [shiftData, attendanceData] = await Promise.all([
        posApi.getWeekShifts(week[0], week[4]),
        // Omit date so backend uses business-timezone "today" (avoids browser/server date mismatch).
        posApi.getAttendance(),
      ]);
      setShifts(shiftData || []);
      setRecords(attendanceData || []);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    if (todayShifts && todayShifts.length > 0) {
      setShifts(todayShifts);
      setRecords(attendanceRecords || []);
      setLoading(false);
    } else {
      load();
    }
    return subscribeToServerEvents(
      "/api/stream/staff",
      "attendance-updated",
      () => load()
    );
  }, [load, todayShifts, attendanceRecords]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  const openRecords = useMemo(
    () => records.filter((record) => !record.timeOut),
    [records]
  );
  const allSlotsFilled = openRecords.length >= 2;

  const scheduledStaff = useMemo(
    () => getScheduledStaffNames(shifts),
    [shifts]
  );

  const staffOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...scheduledStaff,
          ...records.map((record) => String(record.staffName || "").trim()),
        ])
      )
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    [scheduledStaff, records]
  );

  const isValidStaffName = scheduledStaff.some((name) =>
    sameName(name, staffName)
  );

  const activeRecord = useMemo(
    () =>
      openRecords.find((record) => sameName(record.staffName, staffName)) ||
      null,
    [openRecords, staffName]
  );

  const activeOvertime = useMemo(
    () =>
      activeRecord
        ? isOvertime(activeRecord.staffName, shifts, records)
        : false,
    [activeRecord, shifts, records]
  );

  const activeCover = useMemo(
    () =>
      activeRecord ? isCover(activeRecord.staffName, shifts, records) : false,
    [activeRecord, shifts, records]
  );

  const scheduleFor = useCallback(
    (record) => {
      const candidates = shifts.filter(
        (item) =>
          item.shiftDate === record.attendanceDate &&
          toMinutes(item.startTime) <= toMinutes(record.timeIn) &&
          toMinutes(record.timeIn) < toMinutes(item.endTime)
      );
      return (
        candidates.find((item) => sameName(item.staffName, record.staffName)) ||
        candidates[0] ||
        null
      );
    },
    [shifts]
  );

  const coverageFor = useCallback(
    (record) => {
      const candidates = shifts.filter(
        (item) =>
          item.shiftDate === record.attendanceDate &&
          toMinutes(item.startTime) <= toMinutes(record.timeIn) &&
          toMinutes(record.timeIn) < toMinutes(item.endTime)
      );
      if (candidates.length === 0) return "";
      const covered = candidates.filter(
        (item) => !sameName(item.staffName, record.staffName)
      );
      if (covered.length === 0) return "";
      return `Covering ${covered.map((item) => item.staffName).join(", ")}`;
    },
    [shifts]
  );

  const overview = useMemo(
    () =>
      openRecords.map((record) => {
        const overtime = isOvertime(record.staffName, shifts, records);
        const cover = isCover(record.staffName, shifts, records);
        const shift = scheduleFor(record);
        const tone = record.overridden
          ? "override"
          : overtime
            ? "overtime"
            : cover
              ? "cover"
              : "active";
        const label = record.overridden
          ? "Override"
          : overtime
            ? "Overtime"
            : cover
              ? "Cover Shift"
              : "Timed In";
        return {
          record,
          tone,
          label,
          schedule: shift
            ? `${formatClock(shift.startTime)} - ${formatClock(shift.endTime)}`
            : "-",
        };
      }),
    [openRecords, shifts, records, scheduleFor]
  );

  const triggerPinError = (msg = "") => {
    showError(msg);
    setPinError(true);
    setPinShake((n) => n + 1);
  };

  const handlePinChange = (e) => {
    setPin(e.target.value.replace(/\D/g, "").slice(0, 8));
    if (pinError) {
      setPinError(false);
      setError("");
    }
  };

  const openModal = (name = "") => {
    setStaffName(name || localStorage.getItem(LAST_NAME_KEY) || "");
    setPin("");
    setPinError(false);
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const handleClockIn = async () => {
    if (activeRecord) {
      showError(`${activeRecord.staffName} is already timed in. Clock out first.`);
      return;
    }
    if (!staffName.trim()) {
      showError("Enter your name before timing in.");
      return;
    }
    if (!isValidStaffName) {
      showError(`${staffName.trim()} is not in the staff schedule.`);
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      triggerPinError("");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await posApi.clockIn({
        staffName: staffName.trim(),
        pin,
      });
      localStorage.setItem(LAST_NAME_KEY, saved.staffName);
      setPin("");
      setPinError(false);
      setModalOpen(false);
      showNotice(`${saved.staffName} clocked in at ${formatClock(saved.timeIn)}.`);
      await load();
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (!activeRecord) {
      showError("Select a staff member who is currently timed in.");
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      triggerPinError("");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await posApi.clockOut({
        staffName: activeRecord.staffName,
        pin,
      });
      setPin("");
      setPinError(false);
      setModalOpen(false);
      showNotice(`${saved.staffName} clocked out at ${formatClock(saved.timeOut)}.`);
      await load();
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel attendance-panel">
      <div className="section-heading">
        <h2>Time In / Time Out</h2>
        <span className="muted">
          Coverage is detected automatically from the person present at that time.
        </span>
      </div>

      {!modalOpen && loadError && <div className="alert error">{loadError}</div>}
      {notice && (
        <ToastContainer>
          <Toast
            key={noticeKey}
            message={notice}
            success
            onClose={() => setNotice("")}
          />
        </ToastContainer>
      )}
      {error && (
        <ToastContainer>
          <Toast
            key={errorKey}
            message={error}
            onClose={() => {
              setError("");
              setPinError(false);
            }}
          />
        </ToastContainer>
      )}

      <div className="attendance-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => openModal()}
          disabled={loading || allSlotsFilled}
          title={allSlotsFilled ? "All staff slots are currently filled" : loading ? "Loading attendance..." : undefined}
        >
          Time In
        </button>
        <span className="muted">
          {loading
            ? "Loading attendance records..."
            : allSlotsFilled
              ? "All staff slots are currently filled."
              : openRecords.length === 0
                ? "No staff timed in yet."
                : `${openRecords.length} staff currently timed in.`}
        </span>
      </div>

      <div className=" attendance-overview">
        {loading ? (
          <div className="attendance-overview" style={{ width: "100%" }}>
            {[1, 2].map((i) => (
              <div key={i} className="attendance-overview-card skeleton-block" style={{ minHeight: "95px" }} />
            ))}
          </div>
        ) : overview.length === 0 ? (
          <div className="muted" style={{ padding: "0.5rem 0" }}>
            Time in a scheduled staff member to start the day.
          </div>
        ) : (
          overview.map((item) => (
            <button
              key={item.record.id}
              type="button"
              className={`attendance-overview-card ${item.tone}`}
              onClick={() => openModal(item.record.staffName)}
            >
              <div className="attendance-overview-head">
                <strong>{item.record.staffName}</strong>
                <span className="attendance-overview-badge">{item.label}</span>
              </div>
              <div className="muted">
                In {formatClock(item.record.timeIn)}
              </div>
              <div className="muted">Scheduled: {item.schedule}</div>
            </button>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="modal-backdrop">
          <div className="modal modal-compact">
            <div className="modal-header">
              <h3>Time In / Time Out</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setModalOpen(false)}
              >
                X
              </button>
            </div>
            <div className="stack-form">
              <label className="field">
                <span>Staff Name</span>
                <input
                  type="text"
                  className="input"
                  list="attendance-staff-names"
                  placeholder="Select or enter staff name"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  disabled={!!activeRecord}
                  readOnly={!!activeRecord}
                />
                <datalist id="attendance-staff-names">
                  {staffOptions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>PIN</span>
                <input
                  key={pinShake}
                  type="text"
                  autoComplete="off"
                  data-lpignore="true"
                  className={`input pin-masked${pinError ? " pin-input-error pin-shake" : ""}`}
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="4-8 digit PIN"
                  value={pin}
                  onChange={handlePinChange}
                />
                <span className="field-note">Default PIN is 1234.</span>
              </label>
              <div
                className={`input attendance-status-value${
                  activeRecord ? " active" : ""
                }${activeOvertime ? " overtime" : ""}${activeCover ? " cover" : ""}`}
              >
                {activeRecord
                  ? `${activeRecord.staffName} - In ${formatClock(activeRecord.timeIn)}`
                  : staffName.trim()
                    ? `${staffName.trim()} is not timed in`
                    : "No staff selected"}
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleClockIn}
                  disabled={busy || !!activeRecord || !isValidStaffName}
                >
                  {busy ? "Saving..." : "Time In"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={handleClockOut}
                  disabled={busy || !activeRecord}
                >
                  Time Out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="section-heading attendance-list-heading">
        <h3>Today's Attendance</h3>
        <span className="muted">{today}</span>
      </div>

      {loading ? (
        <div className="table-wrap" aria-busy="true">
          <table className="data-table attendance-today-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Duration</th>
                <th>Coverage</th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3].map((i) => (
                <tr key={i}>
                  <td>
                    <div
                      className="skeleton-block"
                      style={{ width: "100px", height: "20px" }}
                    />
                  </td>
                  <td>
                    <div
                      className="skeleton-block"
                      style={{ width: "50px", height: "20px" }}
                    />
                  </td>
                  <td>
                    <div
                      className="skeleton-block"
                      style={{ width: "50px", height: "20px" }}
                    />
                  </td>
                  <td>
                    <div
                      className="skeleton-block"
                      style={{ width: "60px", height: "20px" }}
                    />
                  </td>
                  <td>
                    <div
                      className="skeleton-block"
                      style={{ width: "70px", height: "20px" }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : records.length === 0 ? (
        <div className="empty-state panel">
          <p>No time in records for today yet.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table attendance-today-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Duration</th>
                <th>Coverage</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id}>
                  <td><strong>{record.staffName}</strong></td>
                  <td>{formatClock(record.timeIn)}</td>
                  <td>{formatClock(record.timeOut)}</td>
                  <td>{formatDuration(record.timeIn, record.timeOut)}</td>
                  <td>
                    {record.overridden ? (
                      <span className="badge info">Override</span>
                    ) : coverageFor(record) ? (
                      <span className="badge warning">{coverageFor(record)}</span>
                    ) : (
                      <span className="badge success">Scheduled</span>
                    )}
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
