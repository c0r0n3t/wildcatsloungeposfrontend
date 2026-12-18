import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BACKEND_BASE, checkBackendHealth, posApi } from "./api/posApi";
import { subscribeToServerEvents } from "./api/serverEvents";
import AdminDashboard from "./components/AdminDashboard";
import AttendancePanel from "./components/AttendancePanel";
import OrderQueue from "./components/OrderQueue";
import CashierDashboard from "./components/CashierDashboard";
import CustomerMenu from "./components/CustomerMenu";
import ManagerDashboard from "./components/ManagerDashboard";
import MenuQrPanel from "./components/MenuQrPanel";
import StaffSchedule from "./components/StaffSchedule";
import SettingsPanel from "./components/SettingsPanel";
import {
  DEFAULT_STAFF_PREFERENCES,
  cacheStaffPreferences,
  normalizeStaffPreferences,
  readCachedStaffPreferences,
} from "./utils/staffPreferences";
import { formatMenuClock, formatMenuDays } from "./utils/menuSchedule";
import Toast, { ToastContainer } from "./components/Toast";
import AppUpdaterModal from "./components/AppUpdaterModal";

const OPERATION_VIEWS = [
  { id: "cashier", path: "/cashier", label: "Cashier Dashboard" },
  { id: "barista", path: "/barista", label: "Order Queue" },
  { id: "attendance", path: "/time", label: "Time In / Out" },
];

const WALK_IN_VIEWS = [
  { id: "walk-in", path: "/walk-in", label: "Walk-in Order" },
];

const MANAGEMENT_VIEWS = [
  { id: "schedule", path: "/schedule", label: "Staff Schedule" },
  { id: "manager", path: "/manager", label: "Manager" },
  { id: "admin", path: "/admin", label: "Admin" },
];

function resolveViewFromPath(pathname) {
  const path = pathname.toLowerCase();
  if (path.startsWith("/menu")) return "menu";
  if (path.startsWith("/walk-in")) return "walk-in";
  if (path.startsWith("/barista")) return "barista";
  if (path.startsWith("/time")) return "attendance";
  if (path.startsWith("/schedule")) return "schedule";
  if (path.startsWith("/manager")) return "manager";
  if (path.startsWith("/admin")) return "admin";
  if (path.startsWith("/settings")) return "settings";
  return "cashier";
}

function resolvePathFromView(view, cashierSubTab) {
  if (view === "cashier") {
    return cashierSubTab === "qr" ? "/cashier?tab=qr" : "/cashier";
  }
  if (view === "admin") {
    return "/admin";
  }
  if (view === "settings") {
    return "/settings";
  }
  return [...OPERATION_VIEWS, ...WALK_IN_VIEWS, ...MANAGEMENT_VIEWS]
    .find((item) => item.id === view)?.path || "/cashier";
}

function resolveCashierSubTab() {
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "qr") return "qr";
  if (tab === "walk-in" || window.location.pathname.startsWith("/counter")) {
    return "walk-in";
  }
  return "counter";
}

const STAFF_SESSION_KEY = "pos_staff_session";
const LOGIN_PATH = "/login";
const CAFE_OPENING_HOUR = 0;
const CAFE_CLOSING_HOUR = 24;

function hasManagerRole(session) {
  return String(session?.role || "")
    .split(",")
    .map((role) => role.trim().toUpperCase())
    .includes("MANAGER");
}

function hasAdminRole(session) {
  return String(session?.role || "")
    .split(",")
    .map((role) => role.trim().toUpperCase())
    .includes("ADMIN");
}

function hasManagerAccess(session) {
  return hasManagerRole(session) || hasAdminRole(session);
}

function getManagementViews(session) {
  return MANAGEMENT_VIEWS.filter((view) => {
    if (view.id === "manager") return hasManagerAccess(session);
    if (view.id === "admin") return hasAdminRole(session);
    return true;
  });
}

function getDefaultViewForRole(session) {
  if (hasAdminRole(session)) return "admin";
  if (hasManagerRole(session)) return "manager";
  return "attendance";
}

function isOutsideCafeHours(date = new Date()) {
  const hour = date.getHours();
  return hour < CAFE_OPENING_HOUR || hour >= CAFE_CLOSING_HOUR;
}

function staffAccessBlocked(session) {
  return (
    Boolean(session) &&
    isOutsideCafeHours() &&
    !hasManagerRole(session) &&
    !hasAdminRole(session)
  );
}

// Inline SVG chevrons. These used to be Material Symbols ligatures (e.g.
// "expand_less"), which render as literal words whenever the Google Fonts
// stylesheet cannot load inside the APK WebView.
function ChevronIcon({ direction = "right", className = "" }) {
  const paths = {
    right: "M9 18l6-6-6-6",
    left: "M15 18l-6-6 6-6",
    down: "M6 9l6 6 6-6",
    up: "M6 15l6-6 6 6",
  };
  return (
    <svg
      className={`menu-arrow ${className}`.trim()}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[direction] || paths.right} />
    </svg>
  );
}

export default function App() {
  const [activeView, setActiveView] = useState(() =>
    resolveViewFromPath(window.location.pathname)
  );
  const [cashierSubTab, setCashierSubTab] = useState(resolveCashierSubTab);
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem("pos_sidebar_open") !== "0";
    } catch {
      return true;
    }
  });
  const [sidebarTooltipVisible, setSidebarTooltipVisible] = useState(false);
  const sidebarTooltipTimerRef = useRef(null);
  const [categories, setCategories] = useState([]);
  const [activeShifts, setActiveShifts] = useState(null);
  const [todayShifts, setTodayShifts] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderDashboard, setOrderDashboard] = useState(null);
  const [pendingVoidCount, setPendingVoidCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [backendStatus, setBackendStatus] = useState("checking"); // "checking" | "online" | "offline"
  const [networkToast, setNetworkToast] = useState(null);
  const networkToastId = useRef(0);
  const lastNetworkToastRef = useRef({ message: "", at: 0 });
  const hasLoadedOnceRef = useRef(false);
  const [seeding, setSeeding] = useState(false);
  const [staffSession, setStaffSession] = useState(() => {
    try {
      const session = JSON.parse(localStorage.getItem(STAFF_SESSION_KEY) || "null");
      if (staffAccessBlocked(session)) {
        localStorage.removeItem(STAFF_SESSION_KEY);
        return null;
      }
      return session;
    } catch {
      return null;
    }
  });
  const [loginName, setLoginName] = useState("");
  const [loginPin, setLoginPin] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [staffPreferences, setStaffPreferences] = useState(
    DEFAULT_STAFF_PREFERENCES
  );

  // Menu session state for /menu. The QR itself is a static link; the server
  // opens or refreshes a short-lived menu session for the browser.
  const [qrStatus, setQrStatus] = useState("checking"); // "checking" | "valid" | "closed" | "invalid"
  const [isExitingLoading, setIsExitingLoading] = useState(false);
  const [menuSchedule, setMenuSchedule] = useState(null);
  const staffSessionRef = useRef(staffSession);
  const activeViewRef = useRef(activeView);

  useEffect(() => {
    staffSessionRef.current = staffSession;
  }, [staffSession]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  // Freeze page scrolling while the logout confirmation is on screen.
  useEffect(() => {
    if (!showLogoutConfirm) return;
    const html = document.documentElement;
    const body = document.body;
    const previousHtml = html.style.overflow;
    const previousBody = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = previousHtml;
      body.style.overflow = previousBody;
    };
  }, [showLogoutConfirm]);

  useEffect(() => {
    const onPopState = () => {
      setActiveView(resolveViewFromPath(window.location.pathname));
      setCashierSubTab(resolveCashierSubTab());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const showNetworkToast = useCallback((message, success = false) => {
    if (!message) return;
    const now = Date.now();
    if (
      !success &&
      lastNetworkToastRef.current.message === message &&
      now - lastNetworkToastRef.current.at < 4000
    ) {
      return;
    }
    if (!success) {
      lastNetworkToastRef.current = { message, at: now };
    }
    networkToastId.current += 1;
    setNetworkToast({ key: networkToastId.current, message, success });
  }, []);

  useEffect(() => {
    const offlineMessage =
      "Network Connection Failed. Please check your connection.";
    const onOffline = () => showNetworkToast(offlineMessage);
    const onOnline = () => {
      lastNetworkToastRef.current = { message: "", at: 0 };
      showNetworkToast("Connection restored.", true);
    };
    const onNetworkError = (event) => {
      showNetworkToast(event?.detail?.message || offlineMessage);
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("pos-network-error", onNetworkError);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      onOffline();
    }
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pos-network-error", onNetworkError);
    };
  }, [showNetworkToast]);

  useEffect(() => {
    const staffId = staffSession?.id;
    if (staffId == null) {
      setStaffPreferences({ ...DEFAULT_STAFF_PREFERENCES });
      return undefined;
    }
    // Render the cached preferences immediately, then refresh from the account.
    setStaffPreferences(readCachedStaffPreferences(staffId));
    let cancelled = false;
    (async () => {
      try {
        const data = await posApi.getStaffPreferences();
        if (cancelled) return;
        const normalized = normalizeStaffPreferences(data);
        setStaffPreferences(normalized);
        cacheStaffPreferences(staffId, normalized);
      } catch {
        // Offline or unavailable: keep the cached/default preferences.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [staffSession?.id]);

  // Apply the staff theme to the document root. Signed-out screens (login,
  // customer menu) always fall back to light so a previous dark session does
  // not leak onto the shared terminal.
  useEffect(() => {
    const theme =
      staffSession?.id == null ? "light" : staffPreferences.theme;
    document.documentElement.dataset.theme =
      theme === "dark" ? "dark" : "light";
  }, [staffSession?.id, staffPreferences.theme]);

  const saveStaffPreferences = useCallback(
    async (preferences) => {
      const normalized = normalizeStaffPreferences(preferences);
      const saved = normalizeStaffPreferences(
        await posApi.updateStaffPreferences(normalized)
      );
      setStaffPreferences(saved);
      cacheStaffPreferences(staffSession?.id, saved);
      return saved;
    },
    [staffSession?.id]
  );

  useEffect(() => {
    if (activeView === "menu") return;
    if (!staffSession) {
      if (window.location.pathname !== LOGIN_PATH) {
        window.history.replaceState({}, "", LOGIN_PATH);
      }
      return;
    }
    if (
      window.location.pathname === LOGIN_PATH ||
      window.location.pathname === "/"
    ) {
      const nextView = getDefaultViewForRole(staffSession);
      if (nextView !== activeView) {
        setActiveView(nextView);
      }
      window.history.replaceState({}, "", resolvePathFromView(nextView, cashierSubTab));
    }
  }, [activeView, cashierSubTab, staffSession]);

  useEffect(() => {
    if (
      activeView === "menu" ||
      !staffSession ||
      hasManagerRole(staffSession) ||
      hasAdminRole(staffSession)
    ) {
      return;
    }
    const checkCafeHours = () => {
      if (!isOutsideCafeHours()) return;
      localStorage.removeItem(STAFF_SESSION_KEY);
      setStaffSession(null);
      setLoginPin("");
      setLoginError("Cafe is open from 8:00 AM to 7:00 PM.");
    };
    checkCafeHours();
    const timer = setInterval(checkCafeHours, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") checkCafeHours();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeView, staffSession]);

  const navigateStaffView = (view) => {
    setActiveView(view.id);
    if (view.id === "cashier") setCashierSubTab("counter");
    if (view.id === "walk-in") setCashierSubTab("walk-in");
    closeSidebarOnMobile();
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== view.path) {
      window.history.pushState({}, "", view.path);
    }
  };

  const clearSidebarTooltipTimer = () => {
    if (sidebarTooltipTimerRef.current) {
      clearTimeout(sidebarTooltipTimerRef.current);
      sidebarTooltipTimerRef.current = null;
    }
  };

  const hideSidebarTooltip = () => {
    clearSidebarTooltipTimer();
    setSidebarTooltipVisible(false);
  };

  const handleSidebarTogglePointerDown = (event) => {
    if (event.pointerType !== "touch") return;
    clearSidebarTooltipTimer();
    sidebarTooltipTimerRef.current = setTimeout(() => {
      setSidebarTooltipVisible(true);
    }, 1000);
  };

  const handleSidebarTogglePointerEnd = () => {
    hideSidebarTooltip();
  };

  useEffect(() => () => clearSidebarTooltipTimer(), []);

  const closeSidebarOnMobile = () => {
    if (window.innerWidth > 900) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".sidebar")) {
      active.blur();
    }
    setSidebarOpen(false);
    try { localStorage.setItem("pos_sidebar_open", "0"); } catch {}
  };

  const toggleSidebar = () => {
    const isMobile = window.innerWidth <= 900;
    const opening = !sidebarOpen;
    hideSidebarTooltip();
    if (!opening) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest(".sidebar")) {
        active.blur();
      }
    }
    setSidebarOpen((v) => {
      const next = !v;
      try { localStorage.setItem('pos_sidebar_open', next ? '1' : '0'); } catch {}
      return next;
    });
    if (isMobile && opening) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  };

  const openMenuQr = () => {
    setActiveView("cashier");
    setCashierSubTab("qr");
    closeSidebarOnMobile();
    const target = "/cashier?tab=qr";
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== target) {
      window.history.pushState({}, "", target);
    }
  };

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setConnectionError("");
    try {
      const todayIso = (() => {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, "0");
        const d = String(now.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
      })();

      const queueStatuses = ["PENDING_PAYMENT", "PAID", "READY"];
      const [catData, prodData, queueSets, dashboardData, voidTicketData, activeData, shiftsData, attendanceData] = await Promise.all([
        posApi.getCategories(),
        posApi.getProducts(),
        Promise.all(queueStatuses.map((status) => posApi.getOrders(status))),
        posApi.getOrderDashboard().catch(() => null),
        posApi.getVoidTickets("PENDING").catch(() => []),
        posApi.getActiveShifts().catch(() => null),
        posApi.getShifts(todayIso).catch(() => []),
        posApi.getAttendance().catch(() => []),
      ]);
      const queueOrders = queueSets.flat();
      const seen = new Set();
      const mergedOrders = queueOrders.filter((order) => {
        if (seen.has(order.id)) return false;
        seen.add(order.id);
        return true;
      });
      setCategories(catData);
      setProducts(prodData);
      setOrders(mergedOrders);
      setOrderDashboard(dashboardData);
      setPendingVoidCount((voidTicketData || []).length);
      setActiveShifts(activeData);
      setTodayShifts(shiftsData || []);
      setAttendanceRecords(attendanceData || []);
    } catch (err) {
      console.error(`Cannot reach API at ${BACKEND_BASE}`, err);
      setConnectionError(
        "Unable to connect to the server. Please check your connection and try again."
      );
    } finally {
      if (!silent) {
        setLoading(false);
        setStaffLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (activeView === "menu" || !staffSession) return;
    // If we already loaded once, don't trigger loadAll on view switching
    // because all dashboards share the same global state and fetch on mount anyway.
    if (hasLoadedOnceRef.current) return;
    hasLoadedOnceRef.current = true;
    loadAll(false);
  }, [loadAll, activeView, staffSession]);

  // Ensure fresh data is fetched right after staff login
  useEffect(() => {
    if (staffSession?.token && !hasLoadedOnceRef.current) {
      hasLoadedOnceRef.current = true;
      loadAll(true);
    }
  }, [staffSession?.token, loadAll]);

  // Probe the public health endpoint so a sleeping Render instance shows a
  // clear "starting up" banner instead of a silent, hung screen.
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;
    let status = "online"; // Default to online so it doesn't flash offline banner on initial mount

    const clearRetry = () => {
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
    };

    const setStatus = (next) => {
      if (cancelled || status === next) return;
      const previous = status;
      status = next;
      setBackendStatus(next);
      if (next === "offline") {
        // The backend status banner already communicates offline state.
        // Avoid showing a duplicate toast on login/startup.
      } else if (next === "online" && previous === "offline") {
        lastNetworkToastRef.current = { message: "", alt: 0 };
        showNetworkToast("Server is back online.", true);
        if (staffSessionRef.current || activeViewRef.current === "menu") {
          loadAll(true);
        }
      }
    };

    const scheduleRetry = () => {
      if (retryTimer || cancelled) return;
      retryTimer = setInterval(probe, 15000);
    };

    const probe = async () => {
      const online = await checkBackendHealth();
      if (cancelled) return;
      if (online) {
        setStatus("online");
        clearRetry();
      } else {
        setStatus("offline");
        scheduleRetry();
      }
    };

    const markOffline = () => {
      // Only mark offline if health check actually confirms it's down
      checkBackendHealth().then((online) => {
        if (!online && !cancelled) {
          setStatus("offline");
          scheduleRetry();
        }
      });
    };

    const onOnline = () => probe();

    probe();
    window.addEventListener("pos-network-error", markOffline);
    window.addEventListener("pos-backend-unavailable", markOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", markOffline);

    return () => {
      cancelled = true;
      clearRetry();
      window.removeEventListener("pos-network-error", markOffline);
      window.removeEventListener("pos-backend-unavailable", markOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", markOffline);
    };
  }, [loadAll, showNetworkToast]);

  const ordersRequestRef = useRef(false);
  const refreshOrders = useCallback(async () => {
    if (ordersRequestRef.current) return;
    ordersRequestRef.current = true;
    try {
      const [queueSets, dashboardData] = await Promise.all([
        Promise.all(["PENDING_PAYMENT", "PAID", "READY"].map((status) => posApi.getOrders(status))),
        posApi.getOrderDashboard().catch(() => null),
      ]);
      const seen = new Set();
      setOrders(queueSets.flat().filter((order) => {
        if (seen.has(order.id)) return false;
        seen.add(order.id);
        return true;
      }));
      setOrderDashboard(dashboardData);
    } catch (err) {
      console.error(`Cannot reach API at ${BACKEND_BASE}`, err);
      setConnectionError(
        "Unable to connect to the server. Please check your connection and try again."
      );
    } finally {
      ordersRequestRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!staffSession) return;
    const unsubscribeOrders = subscribeToServerEvents(
      "/api/stream/staff",
      "orders-updated",
      () => refreshOrders()
    );
    const unsubscribeAttendance = subscribeToServerEvents(
      "/api/stream/staff",
      "attendance-updated",
      () => loadAll(true)
    );

    return () => {
      unsubscribeOrders();
      unsubscribeAttendance();
    };
  }, [staffSession, refreshOrders, loadAll]);

  useEffect(() => {
    if (activeView !== "menu") return;
    let cancelled = false;
    let timer;
    let hasLoaded = false;

    const applyStatus = (res) => {
      if (cancelled || !res) return;
      if (res.openTime || res.closeTime || res.openDays) {
        setMenuSchedule({
          openTime: res.openTime || "",
          closeTime: res.closeTime || "",
          openDays: Array.isArray(res.openDays) ? res.openDays : [],
        });
      }
      if (res.menuOpen === false || res.valid === false) {
        setQrStatus("closed");
        return;
      }
      if (!res.sessionId) {
        setQrStatus("invalid");
        return;
      }
      // Drop the legacy ?qr= token from old links; it is no longer needed.
      if (new URLSearchParams(window.location.search).has("qr")) {
        window.history.replaceState({}, "", "/menu");
      }
      setIsExitingLoading(true);
      setTimeout(() => {
        if (!cancelled) {
          setQrStatus("valid");
          setIsExitingLoading(false);
        }
      }, 260);
    };

    const check = async () => {
      try {
        const res = await posApi.openMenuSession();
        hasLoaded = true;
        applyStatus(res);
      } catch (err) {
        if (err?.status === 400 || err?.message?.toLowerCase().includes("closed")) {
          setQrStatus("closed");
          return;
        }
        if (!cancelled && !hasLoaded) {
          setQrStatus("invalid");
        }
      }
    };

    setQrStatus("checking");
    check();
    // Re-check so the menu locks itself at closing time and unlocks again in
    // the same visit once the opening window returns.
    timer = setInterval(check, 60000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeView]);

  const handleSeedSampleData = async () => {
    setSeeding(true);
    setConnectionError("");
    try {
      const catCoffee = await posApi.createCategory({
        name: "Coffee",
        categoryType: "DRINK",
        description: "Espresso and brewed drinks",
      });
      const catTea = await posApi.createCategory({
        name: "Tea & Matcha",
        categoryType: "DRINK",
        description: "Non-coffee signature drinks",
      });
      const catPastry = await posApi.createCategory({
        name: "Pastries",
        categoryType: "PASTRY",
        description: "Fresh baked snacks",
      });

      await Promise.all([
        posApi.createProduct({
          sku: "COF-001",
          name: "Iced Americano",
          price: 95.0,
          stock: 30,
          categoryId: catCoffee.id,
          active: true,
          customizable: true,
          mediumAddon: 15.0,
          largeAddon: 30.0,
        }),
        posApi.createProduct({
          sku: "COF-002",
          name: "Spanish Latte",
          price: 135.0,
          stock: 25,
          categoryId: catCoffee.id,
          active: true,
          customizable: true,
          mediumAddon: 15.0,
          largeAddon: 30.0,
        }),
        posApi.createProduct({
          sku: "TE×001",
          name: "Iced Matcha Latte",
          price: 145.0,
          stock: 20,
          categoryId: catTea.id,
          active: true,
          customizable: true,
          mediumAddon: 15.0,
          largeAddon: 30.0,
        }),
        posApi.createProduct({
          sku: "PAS-001",
          name: "Butter Croissant",
          price: 80.0,
          stock: 18,
          categoryId: catPastry.id,
          active: true,
          customizable: false,
        }),
      ]);
      await loadAll();
    } catch (err) {
      setConnectionError(err.message);
    } finally {
      setSeeding(false);
    }
  };

  const isCustomerMenu = activeView === "menu";

  // Dashboard view transition: keep the outgoing dashboard mounted for a short
  // exit animation, then swap in the new one with an enter animation.
  const [renderedView, setRenderedView] = useState({
    activeView,
    cashierSubTab,
  });
  const [viewPhase, setViewPhase] = useState(""); // "" | "exit" | "enter"
  const renderedViewRef = useRef(renderedView);

  useEffect(() => {
    const next = { activeView, cashierSubTab };
    const prev = renderedViewRef.current;
    if (next.activeView === prev.activeView && next.cashierSubTab === prev.cashierSubTab) {
      return;
    }
    setViewPhase("exit");
    const exitTimer = setTimeout(() => {
      renderedViewRef.current = next;
      setRenderedView(next);
      setViewPhase("enter");
    }, 170);
    return () => clearTimeout(exitTimer);
  }, [activeView, cashierSubTab]);

  useEffect(() => {
    if (viewPhase !== "enter") return;
    const timer = setTimeout(() => setViewPhase(""), 380);
    return () => clearTimeout(timer);
  }, [viewPhase]);

  const pendingCount = orderDashboard?.awaitingPayment ?? orders.filter((o) => o.status === "PENDING_PAYMENT").length;
  const paidCount = orderDashboard?.inBaristaQueue ?? orders.filter((o) => o.status === "PAID" || o.status === "READY").length;

  const renderNavButtons = (views) =>
    views.map((view) => {
      const count =
        view.id === "cashier"
          ? pendingCount
          : view.id === "barista"
            ? paidCount
            : 0;
      const isActive =
        activeView === view.id &&
        !(view.id === "cashier" && cashierSubTab === "qr");
      const shortLabel = {
        "cashier": "Cash",
        "barista": "Queue",
        "attendance": "Time",
        "walk-in": "Walk",
        "schedule": "Sched",
        "manager": "Mgr",
        "admin": "Admin",
      }[view.id] || view.label.slice(0, 4);
      return (
        <button
          key={view.id}
          type="button"
          className={`nav-tab ${isActive ? "active" : ""}`}
          data-short={shortLabel}
          title={view.label}
          onClick={() => navigateStaffView(view)}
        >
          <span className="nav-label">{view.label}</span>
          {view.id === "manager" ? (
            pendingVoidCount > 0 && (
              <span className="tab-count manager-count">{pendingVoidCount}</span>
            )
          ) : (
            count > 0 && <span className="tab-count">{count}</span>
          )}
        </button>
      );
    });

  const handleCashierSubTabChange = (tab) => {
    setCashierSubTab(tab);
    if (tab === "walk-in") {
      setActiveView("walk-in");
      window.history.pushState({}, "", "/walk-in");
    } else if (activeView === "walk-in") {
      setActiveView("cashier");
      window.history.pushState({}, "", "/cashier");
    }
  };

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    setLoginError("");
    if (!loginName.trim()) {
      setLoginError("Staff name is required.");
      return;
    }
    if (!/^\d{4,8}$/.test(loginPin)) {
      setLoginError("PIN must be 4 to 8 digits.");
      return;
    }
    setLoginBusy(true);
    try {
      const user = await posApi.loginStaffUser({
        name: loginName.trim(),
        pin: loginPin,
      });
      localStorage.setItem(STAFF_SESSION_KEY, JSON.stringify(user));
      setStaffSession(user);
      setLoginPin("");
      setLoginError("");
      hasLoadedOnceRef.current = true;
      loadAll(false);
      const nextView = getDefaultViewForRole(user);
      setActiveView(nextView);
      window.history.replaceState(
        {},
        "",
        resolvePathFromView(nextView, cashierSubTab)
      );
    } catch (err) {
      setLoginError(err.message || "Invalid staff name or PIN.");
    } finally {
      setLoginBusy(false);
    }
  };

  useEffect(() => {
    if (activeView === "menu" || !staffSession?.token) return;
    const onExpired = () => {
      localStorage.removeItem(STAFF_SESSION_KEY);
      setStaffSession(null);
      setLoginPin("");
      setLoginError("This account was logged in on another device. Please log in again.");
    };
    window.addEventListener("pos-auth-expired", onExpired);
    return () => window.removeEventListener("pos-auth-expired", onExpired);
  }, [activeView, staffSession]);

  useEffect(() => {
    if (activeView === "menu") return;
    if (staffSession && !staffSession.token) {
      localStorage.removeItem(STAFF_SESSION_KEY);
      setStaffSession(null);
      setLoginPin("");
      setLoginError("Please log in again to continue.");
      return;
    }
    if (!staffSession?.token) return;
    // Navigating while offline must not attempt session validation; a failed
    // transport call is not proof that the session was invalidated.
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let cancelled = false;
    (async () => {
      try {
        const valid = await posApi.validateStaffSession();
        if (!cancelled && valid) {
          localStorage.setItem(STAFF_SESSION_KEY, JSON.stringify(valid));
          setStaffSession((prev) => ({ ...(prev || {}), ...valid }));
        }
      } catch (err) {
        if (cancelled) return;
        // A dropped connection must not log the user out. Only an explicit
        // 401 means the session was invalidated or has expired.
        if (err?.status !== 401) return;
        localStorage.removeItem(STAFF_SESSION_KEY);
        setStaffSession(null);
        setLoginPin("");
        setLoginError(err.message || "Session expired. Please log in again.");
      }
    })();
    return () => { cancelled = true; };
  }, [activeView, staffSession?.token]);

  const handleStaffLogout = async () => {
    setLogoutBusy(true);
    try {
      await posApi.logoutStaffSession();
    } catch (err) {
      // If it's a network error during logout, ignore it so local logout still succeeds cleanly.
      if (!err?.isNetworkError) {
        // ignore other non-critical errors
      }
    }
    localStorage.removeItem(STAFF_SESSION_KEY);
    setStaffSession(null);
    setLoginPin("");
    setLoginError("");
    setShowLogoutConfirm(false);
    setLogoutBusy(false);
    showNetworkToast("Logged out successfully.", true);
  };

  const backendBanner =
    backendStatus === "offline" ? (
      <div className="backend-status-banner" role="status">
        <span className="backend-status-dot" aria-hidden="true" />
        <span>
          Server is offline or starting up. Reconnecting automatically...
        </span>
      </div>
    ) : null;

  if (!isCustomerMenu && !staffSession) {
    return (
      <div key="login-view" className="app-shell session-enter-animation">
        <AppUpdaterModal />
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true" />
            <div>
              <h1>Wildcats Lounge POS</h1>
              <span className="subtitle">Staff Login Required</span>
            </div>
          </div>
        </header>
        {backendBanner}
        {networkToast && (
          <ToastContainer>
            <Toast
              key={networkToast.key}
              message={networkToast.message}
              success={networkToast.success}
              onClose={() => setNetworkToast(null)}
            />
          </ToastContainer>
        )}
        <div className="status-tracker-wrap">
          <section className="panel qr-lock-card">
            <span className="badge info">STAFF ACCESS</span>
            <h2>Login to POS</h2>
            <p className="muted">Use your staff name and 4 to 8-digit PIN.</p>
            <form className="stack-form" onSubmit={handleStaffLogin} style={{ width: "100%", maxWidth: 320, marginTop: 16 }}>
              <label className="field">
                <span>Staff Name</span>
                <input
                  type="text"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  autoComplete="username"
                  placeholder="Enter staff name"
                />
              </label>
              <label className={`field ${loginError ? "shake" : ""}`}>
                <span>PIN</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  data-lpignore="true"
                  className="pin-masked"
                  value={loginPin}
                  onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                  maxLength={8}
                  placeholder="4-8 digit PIN"
                />
              </label>
              {loginError && <div className="alert error">{loginError}</div>}
              <button type="submit" className="btn btn-primary" disabled={loginBusy}>
                {loginBusy ? "Logging in..." : "Login"}
              </button>
            </form>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div
      key="dashboard-view"
      className={`app-shell session-enter-animation${
        !isCustomerMenu && staffPreferences.compactView ? " compact-view" : ""
      }`}
    >
      <AppUpdaterModal />
      {isCustomerMenu && (
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true"></div>
            <div>
              <h1>Wildcats Lounge Menu</h1>
              <span className="subtitle">Freshly brewed - Pay at the counter</span>
            </div>
          </div>
        </header>
      )}

      {backendBanner}

      {networkToast && (
        <ToastContainer>
          <Toast
            key={networkToast.key}
            message={networkToast.message}
            success={networkToast.success}
            onClose={() => setNetworkToast(null)}
          />
        </ToastContainer>
      )}

      <div className={`app-body${!isCustomerMenu ? " staff-layout" : ""}${!isCustomerMenu && !sidebarOpen ? " sidebar-hidden" : ""}`}>
        {!isCustomerMenu && (
          <aside
            className={`sidebar${sidebarOpen ? "" : " is-hidden"}`}
            aria-hidden={!sidebarOpen && window.innerWidth > 900 ? true : undefined}
            inert={!sidebarOpen && window.innerWidth > 900 ? "" : undefined}
          >
            <div className="sidebar-inner">
            <div className="sidebar-header">
              <div className="brand">
                <button
                  type="button"
                  className={`brand-mark sidebar-menu-toggle${sidebarTooltipVisible ? " show-tooltip" : ""}`}
                  onClick={toggleSidebar}
                  onPointerDown={handleSidebarTogglePointerDown}
                  onPointerUp={handleSidebarTogglePointerEnd}
                  onPointerLeave={handleSidebarTogglePointerEnd}
                  onPointerCancel={handleSidebarTogglePointerEnd}
                  onBlur={hideSidebarTooltip}
                  aria-label={sidebarOpen ? "Collapse Navigation Menu" : "Open Navigation Menu"}
                  data-tooltip={sidebarOpen ? "Collapse Navigation Menu" : "Open Navigation Menu"}
                >
                  <ChevronIcon
                    direction={sidebarOpen ? "left" : "right"}
                    className="menu-arrow-desktop"
                  />
                  <ChevronIcon
                    direction={sidebarOpen ? "up" : "down"}
                    className="menu-arrow-mobile"
                  />
                </button>
                <div>
                  <h1>Wildcats Lounge POS</h1>
                  <span className="subtitle">Order - Pay - Queue</span>
                </div>
              </div>
            </div>
            <div className="side-nav-label">Orders</div>
            <nav className="side-nav side-nav-qr" aria-label="Orders">
              <button
                type="button"
                className={`nav-tab ${
                  activeView === "cashier" && cashierSubTab === "qr"
                    ? "active"
                    : ""
                }`}
                data-short="QR"
                title="Online QR Order"
                onClick={openMenuQr}
              >
                <span className="nav-label">Online QR Order</span>
              </button>
              {renderNavButtons(WALK_IN_VIEWS)}
            </nav>
            <div className="side-nav-label">Operations</div>
            <nav className="side-nav" aria-label="Operations">
              {renderNavButtons(OPERATION_VIEWS)}
            </nav>
            <div className="side-nav-label">Management</div>
            <nav className="side-nav" aria-label="Management">
              {renderNavButtons(getManagementViews(staffSession))}
            </nav>
            <div className="sidebar-footer">
              <span className="sidebar-staff-name">
                Logged in as <strong>{staffSession?.name}</strong>
              </span>
              <div style={{ display: "flex", gap: "0.4rem", width: "100%", marginTop: "0.25rem" }}>
                <button
                  type="button"
                  className={`btn btn-sm sidebar-settings-btn${activeView === "settings" ? " active" : ""}`}
                  style={{ flex: 1, textAlign: "center" }}
                  onClick={() => navigateStaffView({ id: "settings", path: "/settings", label: "Settings" })}
                >
                  Settings
                </button>
                <button
                  type="button"
                  className="btn btn-sm sidebar-logout-btn"
                  style={{ flex: 1, textAlign: "center" }}
                  onClick={() => setShowLogoutConfirm(true)}
                >
                  Logout
                </button>
              </div>
            </div>
            </div>
          </aside>
        )}

        {!isCustomerMenu && !sidebarOpen && (
          <button
            type="button"
            className={`brand-mark sidebar-menu-toggle sidebar-menu-float${sidebarTooltipVisible ? " show-tooltip" : ""}`}
            onClick={toggleSidebar}
            onPointerDown={handleSidebarTogglePointerDown}
            onPointerUp={handleSidebarTogglePointerEnd}
            onPointerLeave={handleSidebarTogglePointerEnd}
            onPointerCancel={handleSidebarTogglePointerEnd}
            onBlur={hideSidebarTooltip}
            aria-label="Open Navigation Menu"
            data-tooltip="Open Navigation Menu"
          >
            <ChevronIcon direction="right" className="menu-arrow-desktop" />
            <ChevronIcon direction="down" className="menu-arrow-mobile" />
          </button>
        )}

        <main className="main-content">
        {connectionError && (
          <div className="alert error">{connectionError}</div>
        )}
        {isCustomerMenu ? (
          qrStatus === "checking" ? (
            <div className={`status-tracker-wrap${isExitingLoading ? " menu-loading-exit" : ""}`}>
              <section
                className="panel qr-lock-card menu-loading-card"
                role="status"
                aria-live="polite"
              >
                <span className="menu-loading-spinner" aria-hidden="true" />
                <h2>Loading Menu...</h2>
                <p className="muted">
                  Getting the latest products ready for you.
                </p>
              </section>
            </div>
          ) : qrStatus === "closed" ? (
            <div className="status-tracker-wrap">
              <section className="panel qr-lock-card">
                <div className="qr-lock-icon" aria-hidden="true">
                  🕒
                </div>
                <span className="badge warning">ONLINE ORDERING CLOSED</span>
                <h2>
                  Cafe is Open at {formatMenuClock(menuSchedule?.openTime)} to{" "}
                  {formatMenuClock(menuSchedule?.closeTime)}
                </h2>
                <p className="muted">
                  The QR menu is open {formatMenuDays(menuSchedule?.openDays)}.
                  Please come back during our opening hours to order online.
                </p>
              </section>
            </div>
          ) : qrStatus === "invalid" ? (
            <div className="status-tracker-wrap">
              <section className="panel qr-lock-card">
                <div className="qr-lock-icon" aria-hidden="true">
                  
              </div>
                <span className="badge warning">MENU SESSION</span>
                <h2>Menu is Temporarily Unavailable</h2>
                <p className="muted">
                  We could not start a menu session. Please scan the cafe QR
                  code again. If the problem continues, ask a staff member for
                  help.
                </p>
              </section>
            </div>
          ) : (
            <div className="customer-menu-animate-in">
              <CustomerMenu
                products={products}
                categories={categories}
                orders={orders}
                onOrderPlaced={() => loadAll(true)}
                onSeedSampleData={handleSeedSampleData}
                seeding={seeding}
              />
            </div>
          )
        ) : (
          <div className={`dashboard-view${
            viewPhase ? ` dashboard-view-${viewPhase}` : ""
          }`}>
            {renderedView.activeView === "barista" ? (
              <OrderQueue
                orders={orders}
                onRefresh={loadAll}
                loading={loading}
                activeShifts={activeShifts}
                todayShifts={todayShifts}
                attendanceRecords={attendanceRecords}
              />
            ) : renderedView.activeView === "attendance" ? (
              <AttendancePanel
                todayShifts={todayShifts}
                attendanceRecords={attendanceRecords}
              />
            ) : renderedView.activeView === "schedule" ? (
              <StaffSchedule canEdit={false} />
            ) : renderedView.activeView === "settings" ? (
              <SettingsPanel
                staffSession={staffSession}
                preferences={staffPreferences}
                onSavePreferences={saveStaffPreferences}
                onLogout={() => setShowLogoutConfirm(true)}
              />
            ) : renderedView.activeView === "manager" ? (
              hasManagerAccess(staffSession) ? (
                <ManagerDashboard
                  products={products}
                  categories={categories}
                  onRefresh={loadAll}
                />
              ) : (
                <div className="status-tracker-wrap">
                  <section className="panel qr-lock-card">
                    <span className="badge danger">MANAGER ACCESS ONLY</span>
                    <h2>Manager Role Required</h2>
                    <p className="muted">
                      You must log in at /login using an account with the Manager or
                      Admin role to access /manager.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => navigateStaffView(OPERATION_VIEWS[0])}
                    >
                      Go to Cashier Dashboard
                    </button>
                  </section>
                </div>
              )
            ) : renderedView.activeView === "admin" ? (
              hasAdminRole(staffSession) ? (
                <AdminDashboard onRefresh={loadAll} />
              ) : (
                <div className="status-tracker-wrap">
                  <section className="panel qr-lock-card">
                    <span className="badge danger">ADMIN ACCESS ONLY</span>
                    <h2>Admin Role Required</h2>
                    <p className="muted">
                      You must log in at /login using an account with the Admin role
                      to access /admin.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => navigateStaffView(OPERATION_VIEWS[0])}
                    >
                      Go to Cashier Dashboard
                    </button>
                  </section>
                </div>
              )
            ) : renderedView.activeView === "cashier" &&
              renderedView.cashierSubTab === "qr" ? (
              <MenuQrPanel />
            ) : (
              <CashierDashboard
                products={products}
                categories={categories}
                orders={orders}
                orderDashboard={orderDashboard}
                onRefresh={loadAll}
                loading={loading}
                preferences={staffPreferences}
                subTab={
                  renderedView.activeView === "walk-in"
                    ? "walk-in"
                    : renderedView.cashierSubTab
                }
                onSubTabChange={handleCashierSubTabChange}
                onOpenAttendance={() =>
                  navigateStaffView({
                    id: "attendance",
                    path: "/time",
                    label: "Time In / Out",
                  })
                }
              />
            )}
          </div>
        )}
        </main>
      </div>

      {showLogoutConfirm &&
        createPortal(
          <div className="modal-backdrop logout-backdrop">
            <div className="modal modal-compact session-enter-animation">
              <div className="modal-header">
                <h3>Confirm Logout</h3>
              </div>
              <p className="muted">
                Are you sure you want to log out of Wildcats Lounge POS?
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowLogoutConfirm(false)}
                  disabled={logoutBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleStaffLogout}
                  disabled={logoutBusy}
                >
                  {logoutBusy ? "Logging out..." : "Logout"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}


