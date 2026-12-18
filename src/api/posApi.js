const rawBackendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || "https://wildcatsloungepos.onrender.com").trim();
const normalizedBackendBase = rawBackendBase === "/" ? "" : rawBackendBase.replace(/\/+$/, "");

export const BACKEND_BASE = normalizedBackendBase;
const API_BASE = `${BACKEND_BASE}/api`;
const HEALTH_TIMEOUT_MS = 8000;

/**
 * Lightweight backend probe used by the offline banner. Calls the public
 * health endpoint with its own short timeout so a sleeping Render instance is
 * detected quickly instead of leaving the UI hanging.
 */
export async function checkBackendHealth() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const response = await fetch(`${BACKEND_BASE}/api/health`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const data = await response.json().catch(() => null);
    return data?.status === "UP";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function readSessionToken() {
  try {
    const session = JSON.parse(localStorage.getItem("pos_staff_session") || "null");
    return session?.token || "";
  } catch {
    return "";
  }
}

const MENU_SESSION_KEY = "pos_menu_session";

function readMenuSession() {
  try {
    return sessionStorage.getItem(MENU_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

function storeMenuSession(sessionId) {
  try {
    if (sessionId) {
      sessionStorage.setItem(MENU_SESSION_KEY, sessionId);
    } else {
      sessionStorage.removeItem(MENU_SESSION_KEY);
    }
  } catch {}
}

function isAuthPath(path) {
  return path.includes("/staff-users/login")
    || path.includes("/staff-users/staff-session");
}

function isCustomerMenuPage() {
  if (typeof window === "undefined") return false;
  return window.location.pathname.toLowerCase().startsWith("/menu");
}

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? { ...options.headers }
    : { "Content-Type": "application/json", ...options.headers };
  // The public QR menu can run on a device/browser that still has a stale staff token.
  // Never attach staff auth to menu requests, or a restarted backend will reject them as expired.
  const authToken = isCustomerMenuPage() ? "" : readSessionToken();

  if (authToken && !headers.Authorization && !isCustomerMenuPage()) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  if (isCustomerMenuPage() && !headers["X-Menu-Session"]) {
    const menuSession = readMenuSession();
    if (menuSession) {
      headers["X-Menu-Session"] = menuSession;
    }
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch (err) {
    const msg = String(err?.message || "");
    if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg)) {
      const message = "Network Connection Failed. Please check your connection.";
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("pos-network-error", { detail: { message, path } })
        );
      }
      const networkError = new Error(
        "Cannot connect to server. Please check your network connection."
      );
      networkError.isNetworkError = true;
      throw networkError;
    }
    throw err;
  }

  if (response.status === 401 && authToken && !isAuthPath(path)) {
    window.dispatchEvent(new CustomEvent("pos-auth-expired", { detail: { path } }));
  }

  if (response.status === 502 || response.status === 503 || response.status === 504) {
    window.dispatchEvent(
      new CustomEvent("pos-backend-unavailable", {
        detail: { status: response.status, path },
      })
    );
  }

  if (response.status === 204) {
    return null;
  }

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const error = new Error(
      data?.message || `Request failed (${response.status})`
    );
    error.status = response.status;
    throw error;
  }

  return data;
}

export const posApi = {
  // Categories
  getCategories: () => request("/categories"),
  createCategory: (payload) =>
    request("/categories", { method: "POST", body: JSON.stringify(payload) }),
  updateCategory: (id, payload) =>
    request(`/categories/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  deleteCategory: (id) => request(`/categories/${id}`, { method: "DELETE" }),
  reorderCategories: (categoryIds) =>
    request("/categories/order", {
      method: "PUT",
      body: JSON.stringify(categoryIds),
    }),

  // Products
  getProducts: (search = "", categoryId = "") => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (categoryId) params.set("categoryId", categoryId);
    const qs = params.toString();
    return request(`/products${qs ? `?${qs}` : ""}`);
  },
  createProduct: (payload) =>
    request("/products", { method: "POST", body: JSON.stringify(payload) }),
  updateProduct: (id, payload) =>
    request(`/products/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  deleteProduct: (id) => request(`/products/${id}`, { method: "DELETE" }),

  // Orders
  getOrders: (status = "") => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return request(`/orders${qs}`);
  },
  getOrdersPage: (page = 0, size = 10) => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("size", String(size));
    return request(`/orders?${params.toString()}`);
  },
  getOrderDashboard: (date = "") => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : "";
    return request(`/orders/dashboard${qs}`);
  },
  getOrderById: (id) => request(`/orders/${id}`),
  createCounterSale: (payload, receiptFile) => {
    const formData = new FormData();
    formData.append(
      "payload",
      new Blob([JSON.stringify(payload)], { type: "application/json" })
    );
    if (receiptFile) formData.append("receipt", receiptFile);
    return request("/orders/counter-sale", {
      method: "POST",
      body: formData,
    });
  },
  createOrder: (payload, turnstileToken) =>
    request("/orders", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: turnstileToken ? { "X-Turnstile-Token": turnstileToken } : undefined,
    }),
  payCash: (id, amountPaid, staff1) =>
    request(`/orders/${id}/pay-cash`, {
      method: "POST",
      body: JSON.stringify({ amountPaid, staff1 }),
    }),
  payOnline: (id, receiptFile, amountPaid, staff1) => {
    const formData = new FormData();
    formData.append("receipt", receiptFile);
    if (amountPaid !== undefined && amountPaid !== null && amountPaid !== "") {
      formData.append("amountPaid", String(amountPaid));
    }
    if (staff1) formData.append("staff1", staff1);
    return request(`/orders/${id}/pay-online`, {
      method: "POST",
      body: formData,
    });
  },
  notifyOrder: (id, staff2) =>
    request(`/orders/${id}/notify?staff2=${encodeURIComponent(staff2 || "")}`, {
      method: "POST",
    }),
  completeOrder: (id, staff2) =>
    request(`/orders/${id}/complete?staff2=${encodeURIComponent(staff2 || "")}`, {
      method: "POST",
    }),
  voidOrder: (id) => request(`/orders/${id}/void`, { method: "POST" }),

  // Void Tickets
  getVoidTickets: (status = "") => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return request(`/void-tickets${qs}`);
  },
  requestVoid: (orderId, reason, requestedBy = "") =>
    request(`/void-tickets/orders/${orderId}`, {
      method: "POST",
      body: JSON.stringify({ reason, requestedBy }),
    }),
  approveVoidTicket: (id, reviewedBy = "") =>
    request(`/void-tickets/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({ requestedBy: reviewedBy }),
    }),
  rejectVoidTicket: (id, reviewedBy = "") =>
    request(`/void-tickets/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ requestedBy: reviewedBy }),
    }),
  cancelVoidTicket: (id) =>
    request(`/void-tickets/${id}/cancel`, { method: "POST" }),
  cleanupUnpaidOrders: () =>
    request("/orders/cleanup-unpaid", { method: "POST" }),
  getSalesSummary: (date = "") => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : "";
    return request(`/orders/summary${qs}`);
  },
  getSalesSummaryRange: (startDate, endDate) => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    return request(`/orders/summary?${params.toString()}`);
  },

  // Staff Schedule
  getShifts: (date = "") => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : "";
    return request(`/shifts${qs}`);
  },
  getWeekShifts: (startDate, endDate) => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    const qs = params.toString();
    return request(`/shifts${qs ? `?${qs}` : ""}`);
  },
  getAllShifts: () => request("/shifts/all"),
  getActiveShifts: () => request("/shifts/active"),
  createShift: (payload) =>
    request("/shifts", { method: "POST", body: JSON.stringify(payload) }),
  updateShift: (id, payload) =>
    request(`/shifts/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  loadMockSchedule: () => request("/shifts/mock", { method: "POST" }),
  deleteShift: (id) => request(`/shifts/${id}`, { method: "DELETE" }),
  getAttendance: (date = "") => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : "";
    return request(`/shifts/attendance${qs}`);
  },
  getAttendanceHistory: (startDate, endDate) => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    const qs = params.toString();
    return request(`/shifts/attendance/history${qs ? `?${qs}` : ""}`);
  },
  clockIn: (payload) =>
    request("/shifts/attendance/clock-in", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  clockOut: (payload) =>
    request("/shifts/attendance/clock-out", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  overrideClockIn: (payload) =>
    request("/shifts/override/clock-in", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  overrideClockOut: (payload) =>
    request("/shifts/override/clock-out", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  overrideAttendance: (id, payload) =>
    request(`/shifts/override/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteAttendance: (id) =>
    request(`/shifts/override/${id}`, {
      method: "DELETE",
    }),
  getDutyOverrides: () => request("/shifts/override/duty"),
  setDutyOverride: (payload) =>
    request("/shifts/override/duty", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  clearDutyOverrides: () =>
    request("/shifts/override/duty", {
      method: "DELETE",
    }),
  getStaffUsers: () => request("/staff-users"),
  createStaffUser: (payload) =>
    request("/staff-users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateStaffUser: (id, payload) =>
    request(`/staff-users/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteStaffUser: (id) =>
    request(`/staff-users/${id}`, {
      method: "DELETE",
    }),
  toggleStaffUserActive: (id, active) =>
    request(`/staff-users/${id}/active`, {
      method: "PATCH",
      body: JSON.stringify({ active }),
    }),
  loginStaffUser: (payload) =>
    request("/staff-users/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  changePin: (oldPin, newPin) =>
    request("/staff-users/change-pin", {
      method: "POST",
      body: JSON.stringify({ oldPin, newPin }),
    }),
  validateStaffSession: () => request("/staff-users/staff-session"),
  getStaffPreferences: () => request("/staff-users/preferences"),
  updateStaffPreferences: (payload) =>
    request("/staff-users/preferences", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  logoutStaffSession: () =>
    request("/staff-users/staff-logout", { method: "POST" }),
  // Manager: QR menu opening hours
  getMenuSchedule: () => request("/menu-schedule"),
  updateMenuSchedule: (payload) =>
    request("/menu-schedule", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  // Customer Menu Sessions
  openMenuSession: async () => {
    const res = await request("/menu-session", { method: "POST" });
    storeMenuSession(res?.sessionId || "");
    return res;
  },
  getMenuSession: () => request("/menu-session"),
};

