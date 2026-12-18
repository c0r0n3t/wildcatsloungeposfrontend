import { useCallback, useEffect, useMemo, useState } from "react";
import { posApi } from "../api/posApi";
import { formatStaffOnDuty } from "../utils/staffStatus";
import DatePicker from "./DatePicker";
import Toast, { ToastContainer } from "./Toast";

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getNowTime = () => {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
};

const formatClock = (value) => String(value || "").slice(0, 5) || "—";

export default function AttendanceOverride() {
  const today = getTodayIso();
  const [date, setDate] = useState(today);
  const [records, setRecords] = useState([]);
  const [knownStaff, setKnownStaff] = useState([]);
  const [activeStaff, setActiveStaff] = useState({ staff1: "", staff2: "" });
  const [dutyOverrides, setDutyOverrides] = useState({});
  const [dutyStaff1, setDutyStaff1] = useState("");
  const [dutyStaff2, setDutyStaff2] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setErrorState] = useState("");
  const [errorKey, setErrorKey] = useState(0);
  const [notice, setNoticeState] = useState("");
  const [noticeKey, setNoticeKey] = useState(0);

  const setError = (message) => {
    setErrorState(message);
    if (message) setErrorKey((v) => v + 1);
  };

  const setNotice = (message) => {
    setNoticeState(message);
    if (message) setNoticeKey((v) => v + 1);
  };

  useEffect(() => {
    if (!error) return undefined;
    const timer = setTimeout(() => setError(""), 4000);
    return () => clearTimeout(timer);
  }, [error, errorKey]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice, noticeKey]);

  const [staffName, setStaffName] = useState("");
  const [timeIn, setTimeIn] = useState(getNowTime);
  const [timeOut, setTimeOut] = useState("");

  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editForm, setEditForm] = useState({
    staffName: "",
    timeIn: "",
    timeOut: "",
  });

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const [attendanceData, shiftsData, activeData, overrideData] =
        await Promise.all([
          posApi.getAttendance(date),
          posApi.getAllShifts().catch(() => []),
          posApi.getActiveShifts().catch(() => ({ staff1: "", staff2: "" })),
          posApi.getDutyOverrides().catch(() => ({})),
        ]);
      setRecords(attendanceData || []);
      setActiveStaff(activeData || { staff1: "", staff2: "" });
      setDutyOverrides(overrideData || {});
      setDutyStaff1(activeData?.staff1 || "");
      setDutyStaff2(activeData?.staff2 || "");
      const names = new Set();
      (shiftsData || []).forEach((s) => s.staffName && names.add(s.staffName));
      (attendanceData || []).forEach((r) => r.staffName && names.add(r.staffName));
      setKnownStaff(Array.from(names).sort((a, b) => a.localeCompare(b)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  const activeRecords = useMemo(
    () => records.filter((record) => !record.timeOut),
    [records]
  );

  const staffOnDutyLabel = useMemo(
    () => formatStaffOnDuty(activeStaff) || "No Staff Timed In",
    [activeStaff]
  );

  const handleRoleDutyTimeIn = async (slot) => {
    const name = (slot === "staff1" ? dutyStaff1 : dutyStaff2).trim();
    if (!name) {
      setError("Enter a staff name to time in.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.setDutyOverride(
        slot === "staff1" ? { staff1: name } : { staff2: name }
      );
      setNotice(`Timed in ${name}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRoleDutyTimeOut = async (slot) => {
    const currentName = (slot === "staff1" ? dutyStaff1 : dutyStaff2).trim();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.setDutyOverride(
        slot === "staff1" ? { staff1: "" } : { staff2: "" }
      );
      if (slot === "staff1") {
        setDutyStaff1("");
      } else {
        setDutyStaff2("");
      }
      setNotice(
        currentName ? `Timed out ${currentName}.` : "Timed out staff on duty."
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearDutyOverrides = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.clearDutyOverrides();
      setNotice("Cleared Staff/s on Duty override. Using attendance records.");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleOverrideClockIn = async (e) => {
    e.preventDefault();
    if (!staffName.trim()) {
      setError("Staff name is required.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.overrideClockIn({
        staffName: staffName.trim(),
        attendanceDate: date,
        timeIn: timeIn || getNowTime(),
        timeOut: timeOut || null,
      });
      setNotice(`Overrode time in for ${staffName.trim()}.`);
      setStaffName("");
      setTimeOut("");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickClockOut = async (record) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.overrideClockOut({
        id: record.id,
        timeOut: getNowTime(),
      });
      setNotice(`Overrode time out for ${record.staffName}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (record) => {
    setEditing(record);
    setConfirmDelete(false);
    setEditForm({
      staffName: record.staffName || "",
      timeIn: formatClock(record.timeIn) === "—" ? "" : formatClock(record.timeIn),
      timeOut:
        formatClock(record.timeOut) === "—" ? "" : formatClock(record.timeOut),
    });
    setError("");
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.overrideAttendance(editing.id, {
        staffName: editForm.staffName.trim(),
        timeIn: editForm.timeIn || null,
        timeOut: editForm.timeOut || null,
        clearTimeOut: !editForm.timeOut,
      });
      setNotice(`Updated attendance record for ${editForm.staffName.trim()}.`);
      setEditing(null);
      setConfirmDelete(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async () => {
    if (!editing) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await posApi.deleteAttendance(editing.id);
      setNotice(`Deleted attendance record for ${editing.staffName}.`);
      setConfirmDelete(false);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err.message);
      setConfirmDelete(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="manage-layout">
      <section className="panel attendance-override-panel">
        <div className="section-heading">
          <div>
            <h2>Override Staff/s on Duty</h2>
            <span className="muted">
              Current Staff/s on Duty: <strong>{staffOnDutyLabel}</strong>
              {Object.keys(dutyOverrides).length > 0 ? " (Overridden)" : ""}
            </span>
          </div>
          {Object.keys(dutyOverrides).length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleClearDutyOverrides}
              disabled={saving}
            >
              Reset to Attendance
            </button>
          )}
        </div>

        {(error || notice) && (
          <ToastContainer>
            {error && (
              <Toast
                key={`err-${errorKey}`}
                message={error}
                onClose={() => setError("")}
              />
            )}
            {notice && (
              <Toast
                key={`notice-${noticeKey}`}
                message={notice}
                type="success"
                onClose={() => setNotice("")}
              />
            )}
          </ToastContainer>
        )}

        <div className="stack-form">
          <div className="field">
            <span>Staff/s on Duty (leave blank for none)</span>
            {busy && !records.length ? (
              <div className="duty-override-list">
                <div className="skeleton-block" style={{ height: "40px", marginBottom: "0.6rem" }} />
                <div className="skeleton-block" style={{ height: "40px" }} />
              </div>
            ) : (
              <div className="duty-override-list">
              <div className="duty-override-row">
                <input
                  className="input"
                  list="override-staff-names"
                  placeholder="Staff 1 (leave blank if timed out)"
                  value={dutyStaff1}
                  onChange={(e) => setDutyStaff1(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleRoleDutyTimeIn("staff1")}
                  disabled={saving}
                >
                  Time in
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => handleRoleDutyTimeOut("staff1")}
                  disabled={saving}
                >
                  Time out
                </button>
              </div>
              <div className="duty-override-row">
                <input
                  className="input"
                  list="override-staff-names"
                  placeholder="Staff 2 (leave blank if timed out)"
                  value={dutyStaff2}
                  onChange={(e) => setDutyStaff2(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleRoleDutyTimeIn("staff2")}
                  disabled={saving}
                >
                  Time in
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => handleRoleDutyTimeOut("staff2")}
                  disabled={saving}
                >
                  Time out
                </button>
              </div>
            </div>
            )}
          </div>
        </div>
      </section>

      <section className="panel attendance-override-panel">
        <div className="section-heading">
          <div>
            <h2>Override Time In / Time Out</h2>
            <span className="muted">
              Manager override bypasses staff PIN and shift time restrictions.
            </span>
          </div>
          <DatePicker value={date} onChange={setDate} ariaLabel="Override date" />
        </div>

        <form className="stack-form" onSubmit={handleOverrideClockIn}>
          <label className="field">
            <span>Staff Name</span>
            <input
              className="input"
              list="override-staff-names"
              placeholder="Enter or select staff name"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              required
            />
            <datalist id="override-staff-names">
              {knownStaff.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
          <div className="two-col">
            <label className="field">
              <span>Time In</span>
              <input
                type="time"
                className="input"
                value={timeIn}
                onChange={(e) => setTimeIn(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Time Out (optional)</span>
              <input
                type="time"
                className="input"
                value={timeOut}
                onChange={(e) => setTimeOut(e.target.value)}
              />
            </label>
          </div>
          <div className="inline-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : "Override Time In"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel attendance-records-panel">
        <div className="section-heading">
          <div>
            <h2>Attendance Records ({records.length})</h2>
            <span className="muted">
              {activeRecords.length} currently timed in on {date}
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

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Time In</th>
                <th>Time Out</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {busy && records.length === 0 ? (
                [1, 2, 3].map((i) => (
                  <tr key={i}>
                    <td><div className="skeleton-block" style={{ width: "100px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "70px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "110px", height: "20px" }} /></td>
                  </tr>
                ))
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan="5" className="center muted">
                    No attendance records on {date}.
                  </td>
                </tr>
              ) : (
                records.map((record) => {
                  const isOpen = !record.timeOut;
                  return (
                    <tr key={record.id}>
                      <td>{record.staffName}</td>
                      <td>{formatClock(record.timeIn)}</td>
                      <td>{formatClock(record.timeOut)}</td>
                      <td>
                        <span className={`badge ${isOpen ? "success" : ""}`}>
                          {isOpen ? "Timed In" : "Timed Out"}
                        </span>
                      </td>
                      <td className="actions-cell">
                        <div className="actions-cell-inner">
                          {isOpen && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleQuickClockOut(record)}
                              disabled={saving}
                            >
                              Override Time Out
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => openEdit(record)}
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setConfirmDelete(false);
            setEditing(null);
          }}
        >
          <div
            className="modal modal-compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Edit Record</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setConfirmDelete(false);
                  setEditing(null);
                }}
              >
                Close
              </button>
            </div>
            <form className="stack-form" onSubmit={handleSaveEdit}>
              <label className="field">
                <span>Staff Name</span>
                <input
                  className="input"
                  value={editForm.staffName}
                  onChange={(e) =>
                    setEditForm((prev) => ({
                      ...prev,
                      staffName: e.target.value,
                    }))
                  }
                  required
                />
              </label>
              <div className="two-col">
                <label className="field">
                  <span>Time In</span>
                  <input
                    type="time"
                    className="input"
                    value={editForm.timeIn}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        timeIn: e.target.value,
                      }))
                    }
                    required
                  />
                </label>
                <label className="field">
                  <span>Time Out (leave blank if active)</span>
                  <input
                    type="time"
                    className="input"
                    value={editForm.timeOut}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        timeOut: e.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setConfirmDelete(true)}
                  disabled={saving}
                >
                  Delete Record
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save Record"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editing && confirmDelete && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="modal modal-compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Confirm Delete Record</h3>
            </div>
            <p className="muted">
              Are you sure you want to delete the attendance record for{" "}
              <strong>{editing.staffName}</strong>?
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmDelete(false)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDeleteRecord}
                disabled={saving}
              >
                {saving ? "Deleting..." : "Delete Record"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
