// Staff preferences are stored on the staff user account (backend) so they
// follow the account across devices. A per-staff localStorage cache is kept so
// the UI can render immediately and still work while offline.

export const DEFAULT_STAFF_PREFERENCES = {
  quickCash: true,
  categoryDividers: false,
  categoryOrder: "manager",
  gridAlign: "left",
  soundEnabled: true,
  compactView: false,
  theme: "light",
};

export const CATEGORY_TYPE_ORDER = ["DRINK", "PASTRY", "ADDON"];

export const GRID_ALIGN_OPTIONS = [
  { value: "left", label: "Left side" },
  { value: "right", label: "Right side" },
];

export const CATEGORY_TYPE_LABELS = {
  DRINK: "Drinks",
  PASTRY: "Pastries",
  ADDON: "Add-ons",
  OTHER: "Other",
};

const CACHE_PREFIX = "pos_staff_preferences_";

// Backend defaults unknown/blank category types to DRINK.
export function normalizeCategoryType(value) {
  const type = String(value || "").trim().toUpperCase();
  return type === "PASTRY" || type === "ADDON" ? type : "DRINK";
}

// Returns null for the manager's own category order, otherwise a complete
// DRINK/PASTRY/ADDON sequence (legacy single-type values expand canonically).
export function getCategoryTypeOrder(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.toLowerCase() === "manager") return null;
  const order = [];
  for (const part of raw.split(",")) {
    const type = part.trim().toUpperCase();
    if (CATEGORY_TYPE_ORDER.includes(type) && !order.includes(type)) {
      order.push(type);
    }
  }
  for (const type of CATEGORY_TYPE_ORDER) {
    if (!order.includes(type)) order.push(type);
  }
  return order;
}

export function normalizeCategoryOrder(value) {
  const order = getCategoryTypeOrder(value);
  return order ? order.join(",") : "manager";
}

export function normalizeStaffPreferences(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    quickCash: source.quickCash !== false,
    categoryDividers: source.categoryDividers === true,
    categoryOrder: normalizeCategoryOrder(source.categoryOrder),
    gridAlign: source.gridAlign === "right" ? "right" : "left",
    soundEnabled: source.soundEnabled !== false,
    compactView: source.compactView === true,
    theme: normalizeTheme(source.theme),
  };
}

// Light is the default so cached or legacy preferences without a theme stay
// on the light palette.
export function normalizeTheme(value) {
  return String(value || "").trim().toLowerCase() === "dark" ? "dark" : "light";
}

export function readCachedStaffPreferences(staffId) {
  try {
    if (staffId == null) return { ...DEFAULT_STAFF_PREFERENCES };
    const raw = localStorage.getItem(`${CACHE_PREFIX}${staffId}`);
    if (!raw) return { ...DEFAULT_STAFF_PREFERENCES };
    return normalizeStaffPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_STAFF_PREFERENCES };
  }
}

export function cacheStaffPreferences(staffId, preferences) {
  try {
    if (staffId == null) return;
    localStorage.setItem(
      `${CACHE_PREFIX}${staffId}`,
      JSON.stringify(normalizeStaffPreferences(preferences))
    );
  } catch {
    // Ignore storage failures (private mode / quota).
  }
}
