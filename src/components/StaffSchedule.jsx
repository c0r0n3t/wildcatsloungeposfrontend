import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { posApi } from "../api/posApi";
import FilterSelect from "./FilterSelect";
import Toast, { ToastContainer } from "./Toast";

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const toIsoDate = (value) => {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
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
    return toIsoDate(current);
  });
};

const toMinutes = (value) => {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};

const OPEN_MINUTE = 8 * 60;
const CLOSE_MINUTE = 19 * 60;
const LUNCH_START_MINUTE = 12 * 60;
const LUNCH_END_MINUTE = 13 * 60;

const dayLabel = (isoDate) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
  });

const HALF_HOUR_MINUTES = 30;
const HALF_UNITS_PER_HOUR = 60 / HALF_HOUR_MINUTES;

const toTimeString = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
    minutes % 60
  ).padStart(2, "0")}`;

const formatTimeLabel = (minutes) => {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const suffix = hour < 12 ? "AM" : "PM";
  const display = hour === 12 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${display}:${String(minute).padStart(2, "0")} ${suffix}`;
};

const HOUR_LABELS = Array.from(
  { length: (CLOSE_MINUTE - OPEN_MINUTE) / 60 },
  (_, index) => {
    const start = OPEN_MINUTE + index * 60;
    const end = start + 60;
    return [
      toTimeString(start),
      toTimeString(end),
      `${formatTimeLabel(start)} – ${formatTimeLabel(end)}`,
    ];
  }
);

const LUNCH_HOUR_INDEX = HOUR_LABELS.findIndex(([start]) => start === "12:00");

const buildTimeOptions = (selected) => {
  const values = [];
  for (
    let minute = OPEN_MINUTE;
    minute <= CLOSE_MINUTE;
    minute += HALF_HOUR_MINUTES
  ) {
    values.push(toTimeString(minute));
  }
  if (selected && !values.includes(selected)) values.push(selected);
  values.sort((left, right) => toMinutes(left) - toMinutes(right));
  return values.map((value) => ({
    value,
    label: formatTimeLabel(toMinutes(value)),
  }));
};

const hashStaffName = (name) => {
  let hash = 2166136261;
  for (const char of String(name).toLowerCase()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const staffColor = (name) => {
  const hash = hashStaffName(name);
  const hue = hash % 360;
  const saturation = 62 + ((hash >> 8) % 18);
  const lightness = 78 + ((hash >> 16) % 7);
  return {
    background: `hsl(${hue} ${saturation}% ${lightness}%)`,
    borderColor: `hsl(${hue} ${saturation - 10}% ${lightness - 18}%)`,
    color: `hsl(${hue} ${saturation}% 24%)`,
  };
};

const customColorStyle = (color) => {
  const value = String(color || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return staffColor("");
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  const luminance = red * 0.299 + green * 0.587 + blue * 0.114;
  return {
    background: `#${value}`,
    borderColor: `#${value}`,
    color: luminance < 150 ? "#ffffff" : "#1f2937",
  };
};

const shiftSegments = (shift) => {
  const rawStart = toMinutes(shift.startTime);
  const rawEnd = toMinutes(shift.endTime);
  const segments = [];
  const addSegment = (start, end) => {
    if (end <= start) return;
    segments.push({
      startSlot: (start - OPEN_MINUTE) / HALF_HOUR_MINUTES,
      endSlot: (end - OPEN_MINUTE) / HALF_HOUR_MINUTES,
    });
  };

  addSegment(
    Math.max(rawStart, OPEN_MINUTE),
    Math.min(rawEnd, LUNCH_START_MINUTE)
  );
  addSegment(
    Math.max(rawStart, LUNCH_END_MINUTE),
    Math.min(rawEnd, CLOSE_MINUTE)
  );

  return segments.filter((segment) => segment.endSlot > segment.startSlot);
};

/**
 * Assign each shift to a lane per day so overlapping shifts render side by
 * side instead of on top of each other.
 */
const assignLanes = (shifts, days) => {
  const laneByShiftId = new Map();
  const laneCountByDay = new Map();
  const startColumnByDay = new Map();

  days.forEach((day) => {
    const dayShifts = shifts
      .filter((shift) => shift.shiftDate === day && shiftSegments(shift).length > 0)
      .sort(
        (left, right) =>
          toMinutes(left.startTime) - toMinutes(right.startTime) ||
          toMinutes(left.endTime) - toMinutes(right.endTime)
      );
    const laneEnds = [];
    dayShifts.forEach((shift) => {
      const start = toMinutes(shift.startTime);
      const end = toMinutes(shift.endTime);
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[lane] = end;
      }
      laneByShiftId.set(String(shift.id), lane);
    });
    // Ensure every day always has at least 2 lanes so the column width
    // remains consistent whether 1 or 2 staff members are scheduled.
    const maxLanes = Math.max(2, laneEnds.length);
    laneCountByDay.set(day, maxLanes);
  });

  let column = 2;
  days.forEach((day) => {
    startColumnByDay.set(day, column);
    column += laneCountByDay.get(day);
  });

  return {
    laneByShiftId,
    laneCountByDay,
    startColumnByDay,
    columnCount: Math.max(1, column - 2),
  };
};

function ScheduleGrid({
  days,
  shifts,
  canEdit = false,
  onEdit,
  fitToContainer = false,
  colorFor = staffColor,
  loading = false,
}) {
  const { laneByShiftId, laneCountByDay, startColumnByDay, columnCount } =
    useMemo(() => assignLanes(shifts, days), [shifts, days]);
  const timeColWidth = 135;
  const flexibleColumns = fitToContainer;
  const gridStyle = {
    gridTemplateColumns: `${timeColWidth}px repeat(${columnCount}, minmax(0, 1fr))`,
    width: "100%",
    minWidth: 0,
    "--schedule-cols": columnCount,
  };

  const renderBlock = (shift, segment, segmentIndex, gridRow, gridColumn) => (
    <div
      key={`${shift.id}-${segmentIndex}`}
      className="schedule-block"
      style={{ gridRow, gridColumn, ...colorFor(shift.staffName) }}
    >
      <strong>{shift.staffName}</strong>
      {canEdit && (
        <button
          type="button"
          className="btn btn-ghost btn-sm schedule-edit"
          onClick={() => onEdit(shift)}
        >
          Edit
        </button>
      )}
    </div>
  );

  return (
    <div
      className={`schedule-grid-wrap${
        flexibleColumns ? " schedule-grid-wrap-fit" : ""
      }`}
    >
      <div className="schedule-grid-table" style={gridStyle}>
        <div
          className="schedule-corner"
          style={{ gridRow: "1 / span 2", gridColumn: 1 }}
        >
          Time
        </div>
        {days.map((day) => (
          <div
            key={`day-${day}`}
            className="schedule-head schedule-day-head"
            style={{
              gridRow: "1 / span 2",
              gridColumn: `${startColumnByDay.get(day)} / span ${laneCountByDay.get(day)}`,
            }}
          >
            {dayLabel(day)}
          </div>
        ))}

        {HOUR_LABELS.map(([, , label], hourIndex) => {
          const row = 3 + hourIndex * HALF_UNITS_PER_HOUR;
          const hourStart = toMinutes(HOUR_LABELS[hourIndex][0]);
          const isLunch =
            hourStart >= LUNCH_START_MINUTE && hourStart < LUNCH_END_MINUTE;
          return (
            <Fragment key={`hour-${hourIndex}`}>
              <div
                className="schedule-time"
                style={{
                  gridRow: `${row} / span ${HALF_UNITS_PER_HOUR}`,
                  gridColumn: 1,
                }}
              >
                {label}
              </div>
              {days.map((day) => (
                <div
                  key={`${day}-cell`}
                  className={`schedule-cell-base${isLunch ? " lunch" : ""}`}
                  style={{
                    gridRow: `${row} / span ${HALF_UNITS_PER_HOUR}`,
                    gridColumn: `${startColumnByDay.get(day)} / span ${laneCountByDay.get(day)}`,
                  }}
                >
                  {hourIndex === LUNCH_HOUR_INDEX ? "Lunch Break" : ""}
                </div>
              ))}
            </Fragment>
          );
        })}

        {loading ? (
          days.map((day) => (
            <div
              key={`skel-${day}`}
              className="schedule-block schedule-skeleton-block"
              style={{
                gridRow: "3 / 25",
                gridColumn: `${startColumnByDay.get(day)} / span ${laneCountByDay.get(day)}`,
              }}
            />
          ))
        ) : (
          shifts.flatMap((shift) => {
            const lane = laneByShiftId.get(String(shift.id));
            const startColumn = startColumnByDay.get(shift.shiftDate);
            const dayLanes = laneCountByDay.get(shift.shiftDate) || 2;
            const dayShifts = shifts.filter((s) => s.shiftDate === shift.shiftDate);
            if (lane === undefined || startColumn === undefined) return [];
            return shiftSegments(shift).map((segment, segmentIndex) => {
              const overlappingCount = dayShifts.filter((other) => {
                const otherSegs = shiftSegments(other);
                return otherSegs.some(
                  (seg) =>
                    seg.startSlot < segment.endSlot &&
                    seg.endSlot > segment.startSlot
                );
              }).length;

              const gridColumn =
                overlappingCount <= 1
                  ? `${startColumn} / span ${dayLanes}`
                  : `${startColumn + lane} / span 1`;

              return renderBlock(
                shift,
                segment,
                segmentIndex,
                `${3 + segment.startSlot} / ${3 + segment.endSlot}`,
                gridColumn
              );
            });
          })
        )}
      </div>
    </div>
  );
}

export default function StaffSchedule({ canEdit = false }) {
  const weekDates = getWeekDates(getTodayIso());
  const [day, setDay] = useState("");
  const [staffName, setStaffName] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [colorMode, setColorMode] = useState("AUTO");
  const [customColor, setCustomColor] = useState("#d97706");
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showAddShift, setShowAddShift] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [dayFilter, setDayFilter] = useState("");
  const [staffUsers, setStaffUsers] = useState([]);

  const visibleDays = useMemo(
    () => (dayFilter ? [dayFilter] : weekDates),
    [dayFilter, weekDates]
  );
  const layout = useMemo(
    () => assignLanes(shifts, visibleDays),
    [shifts, visibleDays]
  );
  const timeColWidth = 135;
  const minSubColWidth = visibleDays.length === 1 ? 140 : 90;
  const gridWidth = timeColWidth + layout.columnCount * minSubColWidth + 2;
  const controlsGap = 0;

  const staffNames = useMemo(
    () =>
      Array.from(
        new Set(
          shifts
            .filter((shift) => visibleDays.includes(shift.shiftDate))
            .map((shift) => shift.staffName)
        )
      ).sort((a, b) => String(a).localeCompare(String(b))),
    [shifts, visibleDays]
  );

  const draftShift = useMemo(() => {
    if (!day || !staffName.trim() || !startTime || !endTime) {
      return null;
    }
    if (endTime <= startTime) {
      return null;
    }
    return {
      id: editingShiftId ? `edit-${editingShiftId}` : "draft-shift",
      shiftDate: day,
      staffName: staffName.trim(),
      startTime,
      endTime,
      color: colorMode === "CUSTOM" ? customColor : null,
    };
  }, [
    day,
    staffName,
    startTime,
    endTime,
    colorMode,
    customColor,
    editingShiftId,
  ]);

  const previewShifts = useMemo(() => {
    const base = editingShiftId
      ? shifts.filter((shift) => String(shift.id) !== String(editingShiftId))
      : shifts;
    return draftShift ? [...base, draftShift] : base;
  }, [shifts, editingShiftId, draftShift]);

  const customColors = useMemo(() => {
    const colors = new Map();
    previewShifts.forEach((shift) => {
      if (shift.color && !colors.has(shift.staffName)) {
        colors.set(shift.staffName, customColorStyle(shift.color));
      }
    });
    return colors;
  }, [previewShifts]);

  const colorFor = useCallback(
    (name) => customColors.get(name) || staffColor(name),
    [customColors]
  );

  const loadShifts = useCallback(async () => {
    setLoading(true);
    try {
      const week = getWeekDates(getTodayIso());
      const data = await posApi.getWeekShifts(week[0], week[4]);
      setShifts(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  useEffect(() => {
    let cancelled = false;
    const loadStaffUsers = async () => {
      try {
        const data = await posApi.getStaffUsers();
        if (!cancelled) setStaffUsers(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setStaffUsers([]);
      }
    };
    loadStaffUsers();
    return () => {
      cancelled = true;
    };
  }, []);

  const staffOptions = useMemo(() => {
    const names = new Map();
    staffUsers
      .filter((user) =>
        String(user.role || "")
          .toUpperCase()
          .split(",")
          .map((part) => part.trim())
          .includes("STAFF")
      )
      .forEach((user) => {
        const name = String(user.name || "").trim();
        if (name) names.set(name.toLowerCase(), name);
      });
    if (staffName.trim()) {
      const current = staffName.trim();
      if (!names.has(current.toLowerCase())) names.set(current.toLowerCase(), current);
    }
    return [
      { value: "", label: "Select staff member" },
      ...Array.from(names.values())
        .sort((left, right) => left.localeCompare(right))
        .map((name) => ({ value: name, label: name })),
    ];
  }, [staffUsers, staffName]);

  const openAddShift = () => {
    setEditingShiftId(null);
    setDay("");
    setColorMode("AUTO");
    setCustomColor("#d97706");
    setStaffName("");
    setShowAddShift(true);
  };

  const openEditShift = (shift) => {
    setEditingShiftId(shift.id);
    setDay(shift.shiftDate);
    setStaffName(shift.staffName);
    setStartTime(String(shift.startTime).slice(0, 5));
    setEndTime(String(shift.endTime).slice(0, 5));
    if (shift.color) {
      setColorMode("CUSTOM");
      setCustomColor(shift.color);
    } else {
      setColorMode("AUTO");
      setCustomColor("#d97706");
    }
    setShowAddShift(true);
  };

  const closeShiftModal = () => {
    setShowAddShift(false);
    setEditingShiftId(null);
    setShowDeleteConfirm(false);
    setError("");
  };

  const handleDeleteShift = async () => {
    if (!editingShiftId) return;
    setSaving(true);
    setError("");
    try {
      await posApi.deleteShift(editingShiftId);
      closeShiftModal();
      await loadShifts();
    } catch (err) {
      setError(err.message);
      setShowDeleteConfirm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!day || !staffName.trim()) {
      setError("Please select a day and a staff member.");
      return;
    }
    if (!startTime || !endTime || endTime <= startTime) {
      setError("End time must be after start time.");
      return;
    }
    setSaving(true);
    const payload = {
      shiftDate: day,
      staffName,
      startTime,
      endTime,
      color: colorMode === "CUSTOM" ? customColor : null,
    };
    try {
      if (editingShiftId) {
        await posApi.updateShift(editingShiftId, payload);
        setToast({ type: "success", message: "Shift updated successfully." });
      } else {
        await posApi.createShift(payload);
        setToast({ type: "success", message: "Shift added successfully." });
      }
      setStaffName("");
      setShowAddShift(false);
      setEditingShiftId(null);
      await loadShifts();
    } catch (err) {
      const message = String(err?.message || "Failed to save shift.");
      if (/staff name .*does not exist/i.test(message) || /not in the staff .*database|not in the staff schedule/i.test(message)) {
        setToast({
          type: "error",
          message: `Staff "${payload.staffName}" is not in the database. Please create the user first.`,
        });
      } else {
        setError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="panel schedule-panel-filtered"
      style={{
        width: `calc(${gridWidth + controlsGap}px + 2.6rem + 2px)`,
      }}
    >
      <ToastContainer>
        {toast && (
          <Toast
            type={toast.type}
            message={toast.message}
            onClose={() => setToast(null)}
          />
        )}
      </ToastContainer>
      <div className="section-heading">
        <h2>Staff Schedule</h2>
        {canEdit && (
          <span className="muted">
            Assign staff to weekdays. A shift repeats every week.
          </span>
        )}
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="schedule-filter">
        <div className="field">
          <span>Show Day</span>
          <FilterSelect
            value={dayFilter}
            onChange={setDayFilter}
            options={[
              { value: "", label: "All Days" },
              ...weekDates.map((date) => ({
                value: date,
                label: dayLabel(date),
              })),
            ]}
          />
        </div>
      </div>

      {canEdit && (
        <div className="schedule-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={openAddShift}
          >
            Add Shift
          </button>
          <span className="muted">
            Recurring weekly roster (Monday to Friday).
          </span>
        </div>
      )}

      {loading ? (
        <div className="schedule-legend">
          {[1, 2, 3, 4].map((i) => (
            <span
              key={`skel-legend-${i}`}
              className="schedule-legend-item schedule-skeleton-legend"
            />
          ))}
        </div>
      ) : staffNames.length > 0 ? (
        <div className="schedule-legend">
          {staffNames.map((name) => (
            <span key={name} className="schedule-legend-item">
              <span
                className="schedule-legend-dot"
                style={colorFor(name)}
                aria-hidden="true"
              />
              {name}
            </span>
          ))}
        </div>
      ) : null}

      <ScheduleGrid
        days={visibleDays}
        shifts={shifts}
        canEdit={canEdit}
        onEdit={openEditShift}
        colorFor={colorFor}
        loading={loading}
      />

      {showAddShift && canEdit && (
        <div className="modal-backdrop">
          <div
            className={`modal ${day ? "modal-compact" : "modal-wide"}`}
          >
            <div className="modal-header">
              <h3>{editingShiftId ? "Edit Shift" : "Add Shift"}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeShiftModal}
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="add-shift-modal-body">
                <div className="modal-form-grid">
                  <div className="field">
                    <span>Day</span>
                    <FilterSelect
                      value={day}
                      onChange={setDay}
                      ariaLabel="Day"
                      options={[
                        { value: "", label: "Day not selected" },
                        ...weekDates.map((date) => ({
                          value: date,
                          label: dayLabel(date),
                        })),
                      ]}
                    />
                  </div>
                  <div className="field">
                    <span>Staff Name</span>
                    <FilterSelect
                      value={staffName}
                      onChange={setStaffName}
                      ariaLabel="Staff Name"
                      options={staffOptions}
                    />
                  </div>
                  <div className="field">
                    <span>Start Time</span>
                    <FilterSelect
                      value={startTime}
                      onChange={setStartTime}
                      ariaLabel="Start Time"
                      options={buildTimeOptions(startTime)}
                    />
                  </div>
                  <div className="field">
                    <span>End Time</span>
                    <FilterSelect
                      value={endTime}
                      onChange={setEndTime}
                      ariaLabel="End Time"
                      options={buildTimeOptions(endTime)}
                    />
                  </div>
                  <div className="field">
                    <span>Color</span>
                    <FilterSelect
                      value={colorMode}
                      onChange={setColorMode}
                      ariaLabel="Color"
                      options={[
                        { value: "AUTO", label: "Auto" },
                        { value: "CUSTOM", label: "Custom" },
                      ]}
                    />
                  </div>
                  {colorMode === "CUSTOM" && (
                    <label className="field">
                      <span>Custom Color</span>
                      <input
                        type="color"
                        className="input color-input"
                        value={customColor}
                        onChange={(e) => setCustomColor(e.target.value)}
                      />
                    </label>
                  )}
                </div>

                <div className="schedule-preview">
                  <span className="muted">
                    {`${day ? dayLabel(day) : "Full week"} schedule`}
                  </span>
                  <ScheduleGrid
                    days={day ? [day] : weekDates}
                    shifts={previewShifts}
                    canEdit={false}
                    fitToContainer
                    colorFor={colorFor}
                  />
                </div>
              </div>

              <div className="modal-actions">
                {editingShiftId ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={saving}
                  >
                    Delete Shift
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={closeShiftModal}
                  >
                    Cancel
                  </button>
                )}
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving
                    ? "Saving..."
                    : editingShiftId
                      ? "Save Changes"
                      : "Add Shift"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div
          className="modal-backdrop"
          onClick={() => setShowDeleteConfirm(false)}
        >
          <div
            className="modal modal-compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Delete Shift?</h3>
            </div>
            <p>Are you sure you want to delete this shift? This cannot be undone.</p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowDeleteConfirm(false)}
              >
                Keep Shift
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDeleteShift}
                disabled={saving}
              >
                {saving ? "Deleting..." : "Delete Shift"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
