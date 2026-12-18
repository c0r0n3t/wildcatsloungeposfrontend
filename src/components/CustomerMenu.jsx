import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { posApi } from "../api/posApi";
import { subscribeToServerEvents } from "../api/serverEvents";
import { groupProductsByCategory } from "../utils/productGroups";
import { isLunchBreakAt } from "../utils/staffStatus";
import Toast, { ToastContainer } from "./Toast";

const formatMoney = (value) => `₱${Number(value || 0).toFixed(2)}`;

// The menu view is wrapped in a transformed element for its entry animation.
// A transform creates a containing block, so position:fixed modals rendered
// inside it would be trapped in that wrapper instead of covering the screen.
// Portaling to document.body keeps the backdrop at the true viewport level.
function MenuModal({ onClose, children }) {
  useEffect(() => {
    // Lock background scrolling while the modal is open. The modal itself
    // stays scrollable because it owns its own overflow container.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body
  );
}

const CLIENT_ID_KEY = "pos_customer_client_id";

const TURNSTILE_SITE_KEY = (
  import.meta.env.VITE_TURNSTILE_SITE_KEY || ""
).trim();

let turnstileScriptPromise = null;

function loadTurnstile() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile unavailable"));
  }
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = () => resolve(window.turnstile);
      script.onerror = () => reject(new Error("Failed to load verification"));
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}

// Renders the Cloudflare Turnstile widget and hands the token up to the order
// flow. Only mounted when a site key is configured, so the menu stays usable in
// environments where the captcha is switched off.
function TurnstileWidget({ onToken }) {
  const containerRef = useRef(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !containerRef.current) return undefined;
    let widgetId = null;
    let cancelled = false;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !containerRef.current || !turnstile) return;
        widgetId = turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(""),
          "error-callback": () => onTokenRef.current(""),
        });
      })
      .catch(() => onTokenRef.current(""));
    return () => {
      cancelled = true;
      if (widgetId != null && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
    };
  }, []);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div className="turnstile-widget" ref={containerRef} />;
}

const loadClientId = () => {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const generated =
      window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
};

const getSizeOptions = (product) => {
  if (!product?.customizable || product.sizeOption === false) return [];
  if (product.sizeOptionsJson) {
    try {
      const parsed = JSON.parse(product.sizeOptionsJson);
      if (Array.isArray(parsed)) {
        const options = parsed
          .filter((option) => option && String(option.name || "").trim())
          .map((option) => ({
            name: String(option.name).trim(),
            mode: option.mode === "BASE" ? "BASE" : "ADDON",
            amount: option.amount == null ? "" : String(option.amount),
          }));
        if (options.length > 0) return options;
      }
    } catch {}
  }
  return [
    { name: "REGULAR", mode: "BASE", amount: "" },
    {
      name: "MEDIUM",
      mode: "ADDON",
      amount: String(product.mediumAddon ?? 15),
    },
    {
      name: "LARGE",
      mode: "ADDON",
      amount: String(product.largeAddon ?? 30),
    },
  ];
};

const getTemperatureOptions = (product) => {
  // Temperature is configured independently from size/sweetness drink options.
  if (product?.temperatureOption === false) return [];
  if (product?.temperatureOptionsJson) {
    try {
      const parsed = JSON.parse(product.temperatureOptionsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const values = parsed
          .map((opt) => String(opt || "").trim())
          .map((opt) => (opt === "Cold" ? "Iced" : opt))
          .filter((opt) => opt === "Hot" || opt === "Iced");
        if (values.length > 0) return values;
      }
    } catch {}
  }
  // Backward-compat: older drink products without explicit temperature config.
  if (product?.customizable) return ["Hot", "Iced"];
  return [];
};

const getSweetnessOptions = (product) => {
  if (!product?.customizable || product.sweetnessOption === false) return [];
  if (product.sweetnessOptionsJson) {
    try {
      const parsed = JSON.parse(product.sweetnessOptionsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .map((opt) => {
            const trimmed = String(opt || "").trim();
            if (!trimmed) return "";
            return /^\d+(\.\d+)?$/.test(trimmed) ? `${trimmed}%` : trimmed;
          })
          .filter(Boolean);
      }
    } catch {}
  }
  return ["100% Sugar", "75% Sugar", "50% Sugar", "0% Sugar"];
};

const getSelectedTemperature = (options) => {
  const parts = String(options || "")
    .split("•")
    .map((part) => part.trim().toLowerCase());
  return parts.find((part) => part === "hot" || part === "iced") || "";
};

const getTemperaturePrice = (product, options) => {
  const temperature = getSelectedTemperature(options);
  if (temperature === "iced" && product?.icedPrice != null) {
    return Number(product.icedPrice);
  }
  if (temperature === "hot" && product?.hotPrice != null) {
    return Number(product.hotPrice);
  }
  return Number(product?.price || 0);
};

const ORDER_IDS_KEY = "pos_order_ids";
const LEGACY_ORDER_ID_KEY = "pos_active_order_id";
const ACTIVE_STATUSES = ["PENDING_PAYMENT", "PAID", "READY"];

const loadSavedOrderIds = () => {
  try {
    const raw = localStorage.getItem(ORDER_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map(Number)
          .filter((id) => Number.isFinite(id) && id > 0);
      }
    }
  } catch {}
  const legacy = localStorage.getItem(LEGACY_ORDER_ID_KEY);
  const id = Number(legacy);
  return legacy && Number.isFinite(id) && id > 0 ? [id] : [];
};

const saveOrderIds = (ids) => {
  localStorage.setItem(ORDER_IDS_KEY, JSON.stringify(ids));
  if (ids.length > 0) {
    localStorage.setItem(LEGACY_ORDER_ID_KEY, String(ids[0]));
  } else {
    localStorage.removeItem(LEGACY_ORDER_ID_KEY);
  }
};

const HISTORY_IDS_KEY = "pos_order_history_ids";
const HISTORY_LIMIT = 20;

const loadHistoryOrderIds = () => {
  try {
    const raw = localStorage.getItem(HISTORY_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map(Number)
          .filter((id) => Number.isFinite(id) && id > 0)
          .slice(0, HISTORY_LIMIT);
      }
    }
  } catch {}
  return [];
};

const saveHistoryOrderIds = (ids) => {
  localStorage.setItem(HISTORY_IDS_KEY, JSON.stringify(ids));
};

const STATUS_META = {
  PENDING_PAYMENT: {
    label: "Pay at the Counter",
    tone: "active",
    badge: "warning",
    title: "Pay at the Counter",
    description: "Pay at the counter within 15 minutes to start your order.",
  },
  PAID: {
    label: "Preparing Order",
    tone: "active",
    badge: "info",
    title: "Payment Confirmed",
    description:
      "Thank you! Please wait while our barista prepares your order.",
  },
  READY: {
    label: "Ready for Pickup",
    tone: "done",
    badge: "success",
    title: "Your order is ready!",
    description:
      "The barista is calling your name. Please claim your order at the pickup counter.",
  },
  COMPLETED: {
    label: "Order Completed",
    tone: "done",
    badge: "success",
    title: "Order completed — Enjoy!",
    description:
      "Thank you for visiting Wildcats Lounge. We hope you enjoyed your order.",
  },
  EXPIRED: {
    label: "Order Expired",
    tone: "",
    badge: "danger",
    title: "Order expired (unpaid)",
    description:
      "This order expired because payment was not completed within 15 minutes. Please place a new order if you still wish to order.",
  },
  VOIDED: {
    label: "Order Cancelled",
    tone: "",
    badge: "danger",
    title: "Order cancelled / voided",
    description: "Please ask the cashier if you need assistance.",
  },
};

export default function CustomerMenu({
  products,
  categories,
  orders,
  onOrderPlaced,
  onSeedSampleData,
  seeding,
}) {
  const [clientId] = useState(loadClientId);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [orderType, setOrderType] = useState("DINE_IN");
  const [cart, setCart] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [savedOrderIds, setSavedOrderIds] = useState(loadSavedOrderIds);
  const [historyOrderIds, setHistoryOrderIds] = useState(() =>
    Array.from(new Set([...loadHistoryOrderIds(), ...loadSavedOrderIds()])).slice(
      0,
      HISTORY_LIMIT
    )
  );
  const [activeOrder, setActiveOrder] = useState(() => {
    const ids = loadSavedOrderIds();
    return ids.length ? { id: ids[0] } : null;
  });
  const [showOrderList, setShowOrderList] = useState(false);
  const [orderSummaries, setOrderSummaries] = useState([]);

  const savedOrderIdsRef = useRef(savedOrderIds);
  useEffect(() => {
    savedOrderIdsRef.current = savedOrderIds;
  }, [savedOrderIds]);

  // Drink customization modal state
  const [customizingProduct, setCustomizingProduct] = useState(null);
  const [selectedSize, setSelectedSize] = useState("REGULAR");
  const [selectedTemp, setSelectedTemp] = useState("Iced");
  const [selectedSugar, setSelectedSugar] = useState("100% Sugar");
  const [customNotes, setCustomNotes] = useState("");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!activeOrder?.id) return;
    let cancelled = false;

    const unsubscribe = subscribeToServerEvents(
      "/api/stream/customer",
      "orders-updated",
      (event) => {
        if (cancelled) return;
        try {
          const data = JSON.parse(event.data);
          const updated = Array.isArray(data)
            ? data.find((o) => String(o.id) === String(activeOrder.id))
            : data;
          if (updated && String(updated.id) === String(activeOrder.id)) {
            setActiveOrder(updated);
            if (!ACTIVE_STATUSES.includes(updated.status)) {
              const next = savedOrderIdsRef.current.filter((id) => id !== updated.id);
              if (next.length !== savedOrderIdsRef.current.length) {
                savedOrderIdsRef.current = next;
                setSavedOrderIds(next);
                saveOrderIds(next);
              }
            }
          }
        } catch {}
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeOrder?.id]);

  const visibleProducts = products.filter((p) => {
    if (!p.active) return false;
    const matchesCategory =
      !selectedCategory || String(p.category?.id) === String(selectedCategory);
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q));
    return matchesCategory && matchesSearch;
  });

  const productGroups = groupProductsByCategory(visibleProducts);

  const frequentItems = useMemo(() => {
    const history = new Set(historyOrderIds);
    const grouped = new Map();
    orders.forEach((order) => {
      if (!history.has(order.id)) return;
      if (
        !ACTIVE_STATUSES.includes(order.status) &&
        order.status !== "COMPLETED"
      ) {
        return;
      }
      (order.items || []).forEach((item) => {
        const product = products.find(
          (candidate) => String(candidate.id) === String(item.productId)
        );
        if (!product || !product.active || product.stock <= 0) return;
        const size = item.size || (product.customizable ? "REGULAR" : null);
        const key = `${product.id}|${size || ""}|${item.options || ""}`;
        const current = grouped.get(key) || {
          key,
          product,
          size,
          options: item.options || null,
          count: 0,
          quantity: 0,
          lastOrderId: 0,
        };
        current.count += 1;
        current.quantity += Number(item.quantity || 0);
        current.lastOrderId = Math.max(current.lastOrderId, Number(order.id) || 0);
        grouped.set(key, current);
      });
    });
    return Array.from(grouped.values())
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.quantity - a.quantity ||
          b.lastOrderId - a.lastOrderId
      )
      .slice(0, 5);
  }, [orders, products, historyOrderIds]);

  const getCartQuantity = (productId) =>
    cart
      .filter((item) => item.product.id === productId)
      .reduce((sum, item) => sum + item.quantity, 0);

  const computeUnitPrice = (product, size, options) => {
    const base = getTemperaturePrice(product, options);
    if (!product?.customizable || !size) return base;
    const option = getSizeOptions(product).find(
      (item) => item.name.toLowerCase() === String(size).toLowerCase()
    );
    if (!option) return base;
    const amount = Number(option.amount || 0);
    if (option.mode === "BASE") {
      return option.amount === "" ? base : amount;
    }
    return base + amount;
  };

  const addLineToCart = (product, size, options) => {
    const currentTotalQty = getCartQuantity(product.id);
    if (currentTotalQty >= product.stock) {
      setError(`Only ${product.stock} left in stock for ${product.name}.`);
      return;
    }

    const unitPrice = computeUnitPrice(product, size, options);
    const lineKey = `${product.id}|${size || ""}|${options || ""}`;
    setError("");

    setCart((prev) => {
      const existing = prev.find((item) => item.lineKey === lineKey);
      if (existing) {
        return prev.map((item) =>
          item.lineKey === lineKey
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [
        ...prev,
        {
          lineKey,
          product,
          size,
          options,
          unitPrice,
          quantity: 1,
        },
      ];
    });
  };

  const handleProductClick = (product) => {
    if (product.stock <= 0) return;
    if (getCartQuantity(product.id) >= product.stock) {
      setError(`Only ${product.stock} left in stock for ${product.name}.`);
      return;
    }

    const hasOptions =
      product.customizable || getTemperatureOptions(product).length > 0;
    if (hasOptions) {
      setCustomizingProduct(product);
      setSelectedSize(
        product.sizeOption !== false
          ? getSizeOptions(product)[0]?.name ?? null
          : null
      );
      setSelectedTemp(getTemperatureOptions(product)[0] ?? "Hot");
      setSelectedSugar(getSweetnessOptions(product)[0] ?? "100%");
      setCustomNotes("");
      setError("");
      return;
    }

    addLineToCart(product, null, null);
  };

  const handleConfirmCustomDrink = (e) => {
    e.preventDefault();
    if (!customizingProduct) return;
    const parts = [];
    if (getTemperatureOptions(customizingProduct).length > 0) parts.push(selectedTemp);
    if (customizingProduct.sweetnessOption !== false) parts.push(selectedSugar);
    if (customNotes.trim()) parts.push(customNotes.trim());
    addLineToCart(
      customizingProduct,
      customizingProduct.sizeOption !== false ? selectedSize : null,
      parts.length ? parts.join(" • ") : null
    );
    setCustomizingProduct(null);
  };

  const addFrequentItem = (item) => {
    addLineToCart(item.product, item.size, item.options);
  };

  const customizeFrequentItem = (item) => {
    const parts = String(item.options || "")
      .split(" • ")
      .filter(Boolean);
    let index = 0;
    setCustomizingProduct(item.product);
    const sizeOptions = getSizeOptions(item.product);
    const matchingSize = sizeOptions.find(
      (option) =>
        option.name.toLowerCase() === String(item.size || "").toLowerCase()
    );
    setSelectedSize(
      matchingSize?.name ?? sizeOptions[0]?.name ?? null
    );
    const tempOptions = getTemperatureOptions(item.product);
    const sweetnessOptions = getSweetnessOptions(item.product);
    setSelectedTemp(
      tempOptions.length > 0
        ? parts[index++] || tempOptions[0] || "Iced"
        : tempOptions[0] || "Iced"
    );
    setSelectedSugar(
      item.product.sweetnessOption !== false
        ? parts[index++] || sweetnessOptions[0] || "100%"
        : sweetnessOptions[0] || "100%"
    );
    setCustomNotes(parts.slice(index).join(" • "));
    setError("");
  };

  const updateQuantity = (lineKey, delta) => {
    setError("");
    setCart((prev) => {
      const target = prev.find((item) => item.lineKey === lineKey);
      if (!target) return prev;
      if (delta > 0) {
        const totalForProduct = getCartQuantity(target.product.id);
        if (totalForProduct >= target.product.stock) {
          setError(
            `Only ${target.product.stock} left in stock for ${target.product.name}.`
          );
          return prev;
        }
      }
      return prev
        .map((item) =>
          item.lineKey === lineKey
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0);
    });
  };

  const removeFromCart = (lineKey) => {
    setCart((prev) => prev.filter((item) => item.lineKey !== lineKey));
  };

  const totalAmount = cart.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  const handleSubmitOrder = (e) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setError("Please enter your name so the barista can call you.");
      return;
    }
    if (cart.length === 0) {
      setError("Please add at least one item to your order.");
      return;
    }

    setError("");
    setTurnstileToken("");
    setShowConfirm(true);
  };

  const confirmOrder = async () => {
    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setError("Please complete the verification before placing your order.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const created = await posApi.createOrder(
        {
          customerName: customerName.trim(),
          clientId,
          paymentMethod,
          orderType,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            size: item.size,
            options: item.options,
          })),
        },
        turnstileToken
      );
      const nextIds = [
        created.id,
        ...savedOrderIds.filter((id) => id !== created.id),
      ].slice(0, 10);
      setSavedOrderIds(nextIds);
      saveOrderIds(nextIds);
      const nextHistoryIds = [
        created.id,
        ...historyOrderIds.filter((id) => id !== created.id),
      ].slice(0, HISTORY_LIMIT);
      setHistoryOrderIds(nextHistoryIds);
      saveHistoryOrderIds(nextHistoryIds);
      setActiveOrder(created);
      setCart([]);
      setCustomerName("");
      setShowConfirm(false);
      await onOrderPlaced();
    } catch (err) {
      setError(err.message);
      setShowConfirm(false);
    } finally {
      setSubmitting(false);
    }
  };

  const startNewOrder = () => {
    setActiveOrder(null);
    if (activeOrder?.id) {
      const next = savedOrderIds.filter((id) => id !== activeOrder.id);
      setSavedOrderIds(next);
      saveOrderIds(next);
    }
  };

  const openOrderStatus = async (id) => {
    try {
      const order = await posApi.getOrderById(id);
      setActiveOrder(order);
    } catch (err) {
      setError(err.message);
    }
  };

  const openOrderList = async () => {
    setShowOrderList(true);
    const results = await Promise.allSettled(
      savedOrderIds.map((id) => posApi.getOrderById(id))
    );
    setOrderSummaries(
      results
        .filter(
          (result) =>
            result.status === "fulfilled" &&
            ACTIVE_STATUSES.includes(result.value.status)
        )
        .map((result) => result.value)
    );
  };

  const orderListModal = showOrderList && (
    <MenuModal onClose={() => setShowOrderList(false)}>
      <div className="modal-header">
        <h3>Your Orders</h3>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowOrderList(false)}
        >
          Close
        </button>
      </div>
      <p className="muted">Select an order to view its status.</p>
      <div className="saved-order-list">
        {orderSummaries.length === 0 ? (
          <p className="muted center">No orders found.</p>
        ) : (
          orderSummaries.map((order) => (
            <button
              key={order.id}
              type="button"
              className={`saved-order-item ${
                activeOrder?.id === order.id ? "active" : ""
              }`}
              onClick={() => {
                setActiveOrder(order);
                setShowOrderList(false);
              }}
            >
              <span>
                <strong>{order.customerName}</strong>
                <span className="muted">
                  {new Date(order.createdAt).toLocaleString()}
                </span>
              </span>
              <span className="saved-order-item-right">
                <strong>{formatMoney(order.totalAmount)}</strong>
                <span className={`badge ${STATUS_META[order.status]?.badge || ""}`}>
                  {order.status}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </MenuModal>
  );

  if (activeOrder && activeOrder.orderNumber) {
    const meta = STATUS_META[activeOrder.status] || STATUS_META.PENDING_PAYMENT;
    return (
      <div className="status-tracker-wrap">
        <section className="panel status-card">
          <div className="status-header">
            <div>
              <span className={`badge ${meta.badge}`}>{activeOrder.status}</span>{" "}
              <span className="badge">
                {activeOrder.orderType === "TAKE_OUT" ? "Take Out" : "Dine In"}
              </span>
              <h2>{meta.title}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={openOrderList}
              >
                Your Orders ({savedOrderIds.length})
              </button>
            </div>
            <div className="order-number-box">
              <span className="muted">Order #</span>
              <strong>{activeOrder.orderNumber}</strong>
            </div>
          </div>

          <p className="status-desc">{meta.description}</p>

          <div className="callout-box">
            <div>
              <span className="muted">Customer Name</span>
              <strong className="big-name">{activeOrder.customerName}</strong>
            </div>
            <div>
              <span className="muted">Payment Method</span>
              <strong>
                {activeOrder.paymentMethod === "ONLINE"
                  ? "Online (QR at Counter)"
                  : "Cash at Counter"}
              </strong>
            </div>
            <div>
              <span className="muted">Total Due</span>
              <strong className="big-price">
                {formatMoney(activeOrder.totalAmount)}
              </strong>
            </div>
          </div>

          {activeOrder.status === "PENDING_PAYMENT" && (
            <div className="alert info">
              {activeOrder.paymentMethod === "ONLINE"
                ? "Please scan the store payment QR at the counter, then show your payment receipt to the cashier."
                : "Please proceed to the cashier counter and pay with cash."}
            </div>
          )}

          <div className="step-progress">
            <div className={`step-pill ${meta.tone}`}>{meta.label}</div>
          </div>

          <div className="receipt-lines">
            <h3>Order Summary</h3>
            {activeOrder.items.map((item) => (
              <div key={item.id} className="summary-row">
                <div>
                  <span>
                    {item.productName}
                    {item.size ? ` (${item.size})` : ""} × {item.quantity}
                  </span>
                  {item.options && (
                    <div className="item-options">{item.options}</div>
                  )}
                </div>
                <span>{formatMoney(item.subtotal)}</span>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={startNewOrder}
          >
            {activeOrder.status === "COMPLETED"
              ? "Back to Menu"
              : "Place Another Order"}
          </button>
        </section>
        {orderListModal}
      </div>
    );
  }

  return (
    <>
      {savedOrderIds.length > 0 && (
        <div className="order-status-banner">
          <span>
            {savedOrderIds.length === 1
              ? "You have an existing order."
              : `You have ${savedOrderIds.length} existing orders.`}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={
              savedOrderIds.length === 1
                ? () => openOrderStatus(savedOrderIds[0])
                : openOrderList
            }
          >
            {savedOrderIds.length === 1
              ? "View Order Status"
              : "View Your Orders"}
          </button>
        </div>
      )}
      {isLunchBreakAt(new Date(now)) && (
        <div className="alert info">
          Lunch break: you can still order. Drinks will start preparing at
          1:00 PM.
        </div>
      )}
      <div className="pos-layout">
      <section className="panel catalog-panel">
        {frequentItems.length > 0 && (
          <div className="frequent-orders">
            <div className="frequent-orders-head">
              <h3>Frequently Ordered</h3>
              <span className="muted">Based on your previous orders</span>
            </div>
            <div className="frequent-orders-grid">
              {frequentItems.map((item) => (
                <div className="frequent-order-card" key={item.key}>
                  <span className="frequent-order-count">
                    Ordered {item.count}×
                  </span>
                  <strong>{item.product.name}</strong>
                  {(item.size || item.options) && (
                    <span className="muted">
                      {[item.size, item.options].filter(Boolean).join(" • ")}
                    </span>
                  )}
                  <span>
                    {formatMoney(
                      computeUnitPrice(item.product, item.size, item.options)
                    )}
                  </span>
                  <div className="frequent-order-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => addFrequentItem(item)}
                    >
                      Add
                    </button>
                    {item.product.customizable && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => customizeFrequentItem(item)}
                      >
                        Customize
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="toolbar">
          <input
            type="text"
            className="input search-input"
            placeholder="Search drinks or food..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="category-pills">
            <button
              type="button"
              className={`pill ${selectedCategory === "" ? "active" : ""}`}
              onClick={() => setSelectedCategory("")}
            >
              All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`pill ${
                  String(selectedCategory) === String(cat.id) ? "active" : ""
                }`}
                onClick={() => setSelectedCategory(String(cat.id))}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        {products.length === 0 ? (
          <div className="empty-state">
            <p>The menu has no products yet.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onSeedSampleData}
              disabled={seeding}
            >
              {seeding ? "Loading sample menu..." : "Load Sample Cafe Menu"}
            </button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="empty-state">
            <p>No menu items match your search.</p>
          </div>
        ) : (
          <div className="product-grid" key={selectedCategory || "all"}>
            {productGroups.map((group) => (
              <Fragment key={group.key}>
                <div className="product-grid-divider">
                  <span>{group.name}</span>
                </div>
                {group.products.map((product) => {
                  const outOfStock = product.stock <= 0;
                  const inCartQty = getCartQuantity(product.id);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      className={`product-card ${outOfStock ? "out-of-stock" : ""} ${
                        inCartQty > 0 ? "in-cart" : ""
                      }`}
                      onClick={() => handleProductClick(product)}
                      disabled={outOfStock}
                    >
                      {inCartQty > 0 && (
                        <span className="cart-qty-pill">{inCartQty} in order</span>
                      )}
                      <div>
                        <h3 className="product-name">{product.name}</h3>
                      </div>
                      <div className="product-footer">
                        <span className="price">{formatMoney(product.price)}</span>
                        <span className={`stock ${outOfStock ? "danger" : "available"}`}>
                          {outOfStock ? "Unavailable" : "Available"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
        )}
      </section>

      <aside className="panel cart-panel">
        <div className="cart-header">
          <h2>Your Order</h2>
          {cart.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setCart([])}
            >
              Clear
            </button>
          )}
        </div>

        {error && (
          <ToastContainer>
            <Toast message={error} type="error" onClose={() => setError("")} />
          </ToastContainer>
        )}

        <div className="cart-items">
          {cart.length === 0 ? (
            <p className="muted center">Tap menu items to add them here.</p>
          ) : (
            cart.map((item) => (
              <div key={item.lineKey} className="cart-row">
                <div className="cart-row-info">
                  <strong>
                    {item.product.name}
                    {item.size ? ` (${item.size})` : ""}
                  </strong>
                  {item.options && (
                    <span className="item-options">{item.options}</span>
                  )}
                  <span className="muted">
                    {formatMoney(item.unitPrice)} × {item.quantity}
                  </span>
                </div>
                <div className="cart-row-actions">
                  <div className="cart-row-actions-left">
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => updateQuantity(item.lineKey, -1)}
                    >
                      −
                    </button>
                    <span className="qty-value">{item.quantity}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => updateQuantity(item.lineKey, 1)}
                    >
                      +
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span className="line-total">
                      {formatMoney(item.unitPrice * item.quantity)}
                    </span>
                    <button
                      type="button"
                      className="remove-btn"
                      onClick={() => removeFromCart(item.lineKey)}
                      title="Remove item"
                    >
                      ×
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <form className="checkout-box" onSubmit={handleSubmitOrder}>
          <div className="summary-row total">
            <span>Total</span>
            <span>{formatMoney(totalAmount)}</span>
          </div>

          <label className="field">
            <span>Your Name (for Barista callout)</span>
            <input
              type="text"
              className="input"
              placeholder="e.g. Maria"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </label>

          <label className="field">
            <span>Dining option</span>
            <select
              className="input"
              value={orderType}
              onChange={(e) => setOrderType(e.target.value)}
            >
              <option value="DINE_IN">Dine In</option>
              <option value="TAKE_OUT">Take Out</option>
            </select>
          </label>

          <label className="field">
            <span>How will you pay at the counter?</span>
            <select
              className="input"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="CASH">Cash at Counter</option>
              <option value="ONLINE">Online (Scan Store QR &amp; Show Receipt)</option>
            </select>
          </label>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={submitting || cart.length === 0}
          >
            {submitting ? "Sending Order..." : "Order Now"}
          </button>
        </form>
      </aside>

      {customizingProduct && (
        <MenuModal onClose={() => setCustomizingProduct(null)}>
          <div className="modal-header">
            <h3>Customize {customizingProduct.name}</h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setCustomizingProduct(null)}
            >
              Cancel
            </button>
          </div>

            <form className="stack-form" onSubmit={handleConfirmCustomDrink}>
              {customizingProduct.sizeOption !== false && (
                <div className="field">
                  <span>Size</span>
                  <div className="option-grid">
                    {getSizeOptions(customizingProduct).map((opt) => (
                      <button
                        key={opt.name}
                        type="button"
                        className={`option-btn ${
                          selectedSize === opt.name ? "active" : ""
                        }`}
                        onClick={() => setSelectedSize(opt.name)}
                      >
                        <strong>{opt.name}</strong>
                        <span>
                          {opt.mode === "BASE"
                            ? opt.amount === ""
                              ? "Base"
                              : formatMoney(opt.amount)
                            : `+${formatMoney(opt.amount || 0)}`}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {getTemperatureOptions(customizingProduct).length > 0 && (
                <div className="field">
                  <span>Temperature</span>
                  <div
                    className="option-grid"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(
                        1,
                        getTemperatureOptions(customizingProduct).length
                      )}, minmax(0, 1fr))`,
                    }}
                  >
                    {getTemperatureOptions(customizingProduct).map((temp) => (
                      <button
                        key={temp}
                        type="button"
                        className={`option-btn ${
                          selectedTemp === temp ? "active" : ""
                        }`}
                        onClick={() => setSelectedTemp(temp)}
                      >
                        <strong>{temp}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {customizingProduct.sweetnessOption !== false && (
                <div className="field">
                  <span>Sweetness</span>
                  <div
                    className="option-grid"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(
                        4,
                        Math.max(
                          1,
                          getSweetnessOptions(customizingProduct).length
                        )
                      )}, minmax(0, 1fr))`,
                    }}
                  >
                    {getSweetnessOptions(customizingProduct).map((sugar) => (
                      <button
                        key={sugar}
                        type="button"
                        className={`option-btn ${
                          selectedSugar === sugar ? "active" : ""
                        }`}
                        onClick={() => setSelectedSugar(sugar)}
                      >
                        <strong>{sugar.replace(" Sugar", "")}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="field">
                <span>Notes (optional)</span>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Less ice, oat milk"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                />
              </label>

              <button type="submit" className="btn btn-primary btn-block">
                Add to Order —{" "}
                {formatMoney(
                  computeUnitPrice(
                    customizingProduct,
                    selectedSize,
                    selectedTemp
                  )
                )}
              </button>
            </form>
        </MenuModal>
      )}

      {showConfirm && (
        <MenuModal onClose={() => setShowConfirm(false)}>
            <div className="modal-header">
              <h3>Confirm Your Order</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowConfirm(false)}
              >
                Close
              </button>
            </div>

            <p className="muted">
              Please review your order before sending it to the cashier.
            </p>

            <div className="confirm-details">
              <div className="summary-row">
                <span>Name</span>
                <strong>{customerName.trim()}</strong>
              </div>
              <div className="summary-row">
                <span>Dining</span>
                <strong>
                  {orderType === "TAKE_OUT" ? "Take Out" : "Dine In"}
                </strong>
              </div>
              <div className="summary-row">
                <span>Payment</span>
                <strong>
                  {paymentMethod === "ONLINE" ? "Online (QR)" : "Cash at Counter"}
                </strong>
              </div>
            </div>

            <div className="receipt-lines confirm-items">
              {cart.map((item) => (
                <div key={item.lineKey} className="summary-row">
                  <span>
                    {item.product.name}
                    {item.size ? ` (${item.size})` : ""} × {item.quantity}
                  </span>
                  <span>{formatMoney(item.unitPrice * item.quantity)}</span>
                </div>
              ))}
            </div>

            <div className="summary-row total">
              <span>Total</span>
              <span>{formatMoney(totalAmount)}</span>
            </div>

            {TURNSTILE_SITE_KEY && (
              <div className="turnstile-wrap">
                <TurnstileWidget onToken={setTurnstileToken} />
                {!turnstileToken && (
                  <p className="muted center">Verifying your browser…</p>
                )}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowConfirm(false)}
              >
                Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={confirmOrder}
                disabled={submitting || (TURNSTILE_SITE_KEY && !turnstileToken)}
              >
                {submitting ? "Sending..." : "Place Order"}
              </button>
            </div>
        </MenuModal>
      )}
      {orderListModal}
      </div>
    </>
  );
}
