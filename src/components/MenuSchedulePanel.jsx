import { useCallback, useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import {
  ALL_MENU_DAYS,
  MENU_DAYS,
  formatMenuClock,
  formatMenuDays,
} from "../utils/menuSchedule";
import Toast, { ToastContainer } from "./Toast";

export default function MenuSchedulePanel() {
  const [openTime, setOpenTime] = useState("00:00");
  const [closeTime, setCloseTime] = useState("23:59");
  const [openDays, setOpenDays] = useState(ALL_MENU_DAYS);
  const [isOpenNow, setIsOpenNow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const schedule = await posApi.getMenuSchedule();
      setOpenTime(schedule?.openTime || "00:00");
      setCloseTime(schedule?.closeTime || "23:59");
      setOpenDays(
        Array.isArray(schedule?.openDays) && schedule.openDays.length
          ? schedule.openDays
          : ALL_MENU_DAYS
      );
      setIsOpenNow(Boolean(schedule?.open));
    } catch (err) {
      setError(err.message || "Unable to load the QR menu hours.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleDay = (day) => {
    setOpenDays((current) =>
      current.includes(day)
        ? current.filter((value) => value !== day)
        : [...current, day]
    );
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (openDays.length === 0) {
      setError("Select at least one day the QR menu is open.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const schedule = await posApi.updateMenuSchedule({
        openTime,
        closeTime,
        openDays,
      });
      setOpenTime(schedule?.openTime || openTime);
      setCloseTime(schedule?.closeTime || closeTime);
      setOpenDays(schedule?.openDays || openDays);
      setIsOpenNow(Boolean(schedule?.open));
      setNotice("QR menu hours saved.");
    } catch (err) {
      setError(err.message || "Unable to save the QR menu hours.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel menu-schedule-panel">
      <div className="section-heading">
        <div>
          <h2>Online QR Menu Hours</h2>
          <span className="muted">
            Control when customers can browse and order from the QR menu. This
            is separate from staff terminal hours, so closing staff can still
            use the POS after online ordering stops.
          </span>
        </div>
        <span className={`badge ${isOpenNow ? "success" : "warning"}`}>
          {loading ? "Checking..." : isOpenNow ? "OPEN NOW" : "CLOSED NOW"}
        </span>
      </div>

      <p className="muted">
        {isOpenNow
          ? "Customers can open the QR menu right now."
          : `Customers currently see: "Cafe is open at ${formatMenuClock(
              openTime
            )} to ${formatMenuClock(closeTime)}". The QR menu is open ${formatMenuDays(
              openDays
            )}.`}
      </p>

      <form className="menu-schedule-form" onSubmit={handleSave}>
        <div className="menu-schedule-times">
          <label className="field">
            <span>Opening time</span>
            <input
              type="time"
              className="input"
              value={openTime}
              onChange={(event) => setOpenTime(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Closing time</span>
            <input
              type="time"
              className="input"
              value={closeTime}
              onChange={(event) => setCloseTime(event.target.value)}
              required
            />
          </label>
        </div>

        <fieldset className="menu-schedule-days">
          <legend>Days the QR menu is open</legend>
          <div className="menu-schedule-day-grid">
            {MENU_DAYS.map((day) => (
              <label key={day.value} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={openDays.includes(day.value)}
                  onChange={() => toggleDay(day.value)}
                />
                <span>{day.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="menu-schedule-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Menu Hours"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={load}
            disabled={loading || saving}
          >
            Reset
          </button>
        </div>
      </form>

      <ToastContainer>
        <Toast message={error} onClose={() => setError("")} />
        <Toast message={notice} success onClose={() => setNotice("")} />
      </ToastContainer>
    </section>
  );
}
