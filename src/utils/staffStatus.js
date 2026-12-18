export const getTodayIso = () => {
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

const sameName = (left, right) =>
  String(left || "").trim().toLowerCase() ===
  String(right || "").trim().toLowerCase();

export const formatStaffOnDuty = (active) => {
  const staff1 = String(active?.staff1 || "").trim();
  const staff2 = String(active?.staff2 || "").trim();
  if (staff1 && staff2) {
    return sameName(staff1, staff2) ? staff1 : `${staff1} and ${staff2}`;
  }
  return staff1 || staff2 || "";
};

export const getScheduledStaffNames = (shifts = []) =>
  [
    ...new Set(
      shifts
        .map((shift) => String(shift.staffName || "").trim())
        .filter(Boolean)
    ),
  ].sort((a, b) => a.localeCompare(b));

export const isLunchBreakAt = (date = new Date()) => {
  const minutes = date.getHours() * 60 + date.getMinutes();
  return minutes >= 720 && minutes < 780;
};

export const isOrderHeldForLunch = (order, now = Date.now()) =>
  Boolean(
    order?.prepareAfter && new Date(order.prepareAfter).getTime() > now
  );

const findActiveRecord = (staffName, records) => {
  if (!staffName) return null;
  return records.find(
    (record) => !record.timeOut && sameName(record.staffName, staffName)
  );
};

const overlappingShifts = (record, shifts) =>
  shifts.filter(
    (item) =>
      item.shiftDate === record.attendanceDate &&
      toMinutes(item.startTime) <= toMinutes(record.timeIn) &&
      toMinutes(record.timeIn) < toMinutes(item.endTime)
  );

export const isCover = (staffName, shifts, records) => {
  const active = findActiveRecord(staffName, records);
  if (!active) return false;

  const candidates = overlappingShifts(active, shifts);
  if (candidates.length === 0) return false;

  return !candidates.some((item) => sameName(item.staffName, staffName));
};

export const isOvertime = (staffName, shifts, records) => {
  const active = findActiveRecord(staffName, records);
  if (!active) return false;

  const today = getTodayIso();
  const now = currentMinutes();
  const candidates = shifts.filter(
    (item) =>
      item.shiftDate === today &&
      toMinutes(item.startTime) <= now &&
      toMinutes(item.endTime) > toMinutes(active.timeIn)
  );
  const shift =
    candidates.find((item) => sameName(item.staffName, staffName)) ||
    candidates[0];
  if (!shift) return false;
  if (sameName(shift.coveredByName, staffName)) return false;

  return now > toMinutes(shift.endTime);
};
