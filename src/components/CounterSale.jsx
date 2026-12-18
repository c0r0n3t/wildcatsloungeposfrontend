import { Fragment, useCallback, useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import { subscribeToServerEvents } from "../api/serverEvents";
import { groupProductsByCategory } from "../utils/productGroups";
import {
  DEFAULT_STAFF_PREFERENCES,
  getCategoryTypeOrder,
  normalizeCategoryType,
} from "../utils/staffPreferences";
import {
  formatStaffOnDuty,
  getTodayIso,
  isLunchBreakAt,
  isOvertime,
} from "../utils/staffStatus";

const formatMoney = (value) => `₱${Number(value || 0).toFixed(2)}`;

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

const requiresBarista = (product) => {
  const type = product.category?.categoryType;
  if (type) return String(type).toUpperCase() !== "PASTRY";
  const category = String(product.category?.name || "").toLowerCase();
  return (
    !category.includes("pastry") &&
    !category.includes("pastries") &&
    !category.includes("dessert")
  );
};

export default function CounterSale({
  products,
  categories,
  onRefresh,
  initialStaff1 = "",
  initialStaffOnDuty = "",
  initialCashierOvertime = false,
  lunchStaffName = "",
  lunchStaffNames = [],
  lunchStaffConfirmed = false,
  onLunchStaffNameChange = () => {},
  onConfirmLunchStaff = () => {},
  preferences = DEFAULT_STAFF_PREFERENCES,
}) {
  const [staff1, setStaff1] = useState(initialStaff1);
  const [staffOnDuty, setStaffOnDuty] = useState(initialStaffOnDuty);
  const [cashierOvertime, setCashierOvertime] = useState(initialCashierOvertime);
  const [cart, setCart] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState("CASH"); // CASH | ONLINE
  const [cashAmount, setCashAmount] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [orderType, setOrderType] = useState("DINE_IN");
  const [now, setNow] = useState(Date.now());
  const walkinPrefs = preferences;

  const [customizingProduct, setCustomizingProduct] = useState(null);
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedTemp, setSelectedTemp] = useState("Hot");
  const [selectedSugar, setSelectedSugar] = useState("100% Sugar");
  const [customNotes, setCustomNotes] = useState("");

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const syncCashier = async () => {
      try {
        const today = getTodayIso();
        const [active, shifts, attendance] = await Promise.all([
          posApi.getActiveShifts(),
          posApi.getShifts(today),
          posApi.getAttendance(),
        ]);
        if (cancelled) return;
        const name = active?.staff1 || active?.staff2 || "";
        setStaff1(name);
        setStaffOnDuty(formatStaffOnDuty(active));
        setCashierOvertime(
          isOvertime(name, shifts || [], attendance || [])
        );
      } catch {
        if (!cancelled) {
          setStaff1("");
          setStaffOnDuty("");
          setCashierOvertime(false);
        }
      }
    };
    syncCashier();
    const unsubscribe = subscribeToServerEvents(
      "/api/stream/staff",
      "attendance-updated",
      () => syncCashier()
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!onRefresh) return;
    return subscribeToServerEvents(
      "/api/stream/staff",
      "orders-updated",
      () => onRefresh(true)
    );
  }, [onRefresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 10000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    };
  }, [receiptPreviewUrl]);

  const isSearching = Boolean(search.trim());

  const categoryCounts = products.reduce((counts, product) => {
    if (!product.active) return counts;
    const key =
      product.category?.id != null
        ? String(product.category.id)
        : "uncategorized";
    counts.set(key, (counts.get(key) || 0) + 1);
    return counts;
  }, new Map());

  const categoryTiles = categories
    .map((category) => ({
      id: String(category.id),
      name: category.name || "Untitled category",
      count: categoryCounts.get(String(category.id)) || 0,
      type: normalizeCategoryType(category.categoryType),
    }))
    .filter((category) => category.count > 0);

  if (categoryCounts.get("uncategorized")) {
    categoryTiles.push({
      id: "uncategorized",
      name: "Other",
      count: categoryCounts.get("uncategorized"),
      type: "OTHER",
    });
  }

  const preferredTypeOrder = getCategoryTypeOrder(walkinPrefs.categoryOrder);

  const categoryTypeOrder = (() => {
    if (!preferredTypeOrder) {
      // Keep the manager's category ordering (first appearance wins).
      const typeOrder = [];
      for (const tile of categoryTiles) {
        if (!typeOrder.includes(tile.type)) typeOrder.push(tile.type);
      }
      return typeOrder;
    }
    const typeOrder = [...preferredTypeOrder];
    for (const tile of categoryTiles) {
      if (!typeOrder.includes(tile.type)) typeOrder.push(tile.type);
    }
    return typeOrder;
  })();

  const orderedCategoryTiles = preferredTypeOrder
    ? categoryTypeOrder.flatMap((type) =>
        categoryTiles.filter((tile) => tile.type === type)
      )
    : categoryTiles;

  const walkinCategoryGroups = walkinPrefs.categoryDividers
    ? categoryTypeOrder
        .map((type) => ({
          type,
          tiles: categoryTiles.filter((tile) => tile.type === type),
        }))
        .filter((group) => group.tiles.length > 0)
    : null;

  const gridAlignClass =
    walkinPrefs.gridAlign === "right" ? " walkin-grid-align-right" : "";

  const selectedCategoryName =
    categoryTiles.find((category) => category.id === String(selectedCategory))
      ?.name ||
    categories.find(
      (category) => String(category.id) === String(selectedCategory)
    )?.name ||
    "Menu";

  const showingCategories = !selectedCategory && !isSearching;

  const visibleProducts = products.filter((product) => {
    const matchesSearch = String(product.name || "")
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    const categoryKey =
      product.category?.id != null
        ? String(product.category.id)
        : "uncategorized";
    const matchesCategory =
      !selectedCategory || categoryKey === String(selectedCategory);
    return product.active && matchesSearch && matchesCategory;
  });

  const productGroups = groupProductsByCategory(visibleProducts);

  const cartQuantity = useCallback(
    (productId) =>
      cart
        .filter((item) => String(item.product.id) === String(productId))
        .reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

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
    const currentTotalQty = cartQuantity(product.id);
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

  const addProduct = (product) => {
    if (product.stock <= 0) return;
    if (cartQuantity(product.id) >= product.stock) {
      setError(`Only ${product.stock} left in stock for ${product.name}.`);
      return;
    }
    setError("");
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
      return;
    }
    addLineToCart(product, null, null);
  };

  const renderProductTile = (product) => {
    const outOfStock = product.stock <= 0;
    const inSaleQty = cartQuantity(product.id);
    return (
      <button
        key={product.id}
        type="button"
        className={`product-tile ${outOfStock ? "out-of-stock" : ""} ${
          inSaleQty > 0 ? "in-cart" : ""
        }`}
        onClick={() => addProduct(product)}
        disabled={outOfStock}
      >
        {inSaleQty > 0 && (
          <span className="product-tile-qty">{inSaleQty} in sale</span>
        )}
        <span className="product-tile-initial" aria-hidden="true">
          {String(product.name || "?").trim().charAt(0).toUpperCase()}
        </span>
        <span className="product-tile-name">{product.name}</span>
        <span className="product-tile-footer">
          <span className="price">{formatMoney(product.price)}</span>
          <span className={`stock ${outOfStock ? "danger" : "available"}`}>
            {outOfStock
              ? "Unavailable"
              : product.category?.categoryType === "PASTRY"
                ? `${product.stock} available`
                : "Available"}
          </span>
        </span>
      </button>
    );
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

  const changeQuantity = (lineKey, delta) => {
    setError("");
    setCart((prev) =>
      prev
        .map((item) =>
          item.lineKey === lineKey
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const total = cart.reduce(
    (sum, item) => sum + Number(item.unitPrice || item.product.price || 0) * item.quantity,
    0
  );
  const parsedCash = Number(cashAmount || 0);
  const change = Math.max(0, parsedCash - total);
  const hasPastry = cart.some((item) => !requiresBarista(item.product));
  const hasDrink = cart.some((item) => requiresBarista(item.product));
  const lunchBreak = isLunchBreakAt(new Date(now));
  const needsLunchStaffName = lunchBreak && !staff1;
  const lunchStaffNameValid = lunchStaffNames.some(
    (name) => name.toLowerCase() === lunchStaffName.trim().toLowerCase()
  );
  const saleStaff1 =
    staff1 ||
    (needsLunchStaffName && lunchStaffConfirmed && lunchStaffNameValid
      ? lunchStaffName.trim()
      : "");
  const canSell = Boolean(saleStaff1);

  const handleReceiptChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    setReceiptFile(file);
    setReceiptPreviewUrl(file ? URL.createObjectURL(file) : "");
    setError("");
  };

  const handleCompleteSale = async () => {
    if (!canSell) {
      setError("Confirm the staff handling this sale first.");
      return;
    }
    if (cart.length === 0) {
      setError("Add at least one item to the sale.");
      return;
    }
    if (hasDrink && !customerName.trim()) {
      setError("Customer name is required for drinks.");
      return;
    }
    if (paymentMethod === "CASH" && parsedCash < total) {
      setError(`Amount received must be at least ${formatMoney(total)}.`);
      return;
    }
    if (paymentMethod === "ONLINE" && !receiptFile) {
      setError("Please take or upload a photo of the customer's QR payment receipt.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        staff1: saleStaff1,
        customerName: customerName.trim(),
        orderType,
        paymentMethod,
        amountPaid:
          paymentMethod === "ONLINE"
            ? Number(total.toFixed(2))
            : Number(parsedCash.toFixed(2)),
        items: cart.map((item) => ({
          productId: item.product.id,
          quantity: item.quantity,
          size: item.size || null,
          options: item.options || null,
        })),
      };
      const saved = await posApi.createCounterSale(
        payload,
        paymentMethod === "ONLINE" ? receiptFile : null
      );
      const savedOrders = Array.isArray(saved) ? saved : [saved];
      const pastryOrder = savedOrders.find((order) => order.status === "COMPLETED");
      const drinkOrder = savedOrders.find((order) => order.status === "PAID");
      const totalChange = savedOrders.reduce(
        (sum, order) => sum + Number(order.changeAmount || 0),
        0
      );
      const routes = [];
      if (pastryOrder) routes.push(`${pastryOrder.orderNumber} completed`);
      if (drinkOrder) {
        routes.push(
          drinkOrder.prepareAfter
            ? `${drinkOrder.orderNumber} held until 1:00 PM`
            : `${drinkOrder.orderNumber} sent to Order Queue`
        );
      }
      const paymentLabel =
        paymentMethod === "ONLINE"
          ? "QR payment recorded"
          : `Change: ${formatMoney(totalChange)}`;
      setNotice(`${routes.join(" • ")}. ${paymentLabel}.`);
      setCart([]);
      setCashAmount("");
      setCustomerName("");
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
      setReceiptFile(null);
      setReceiptPreviewUrl("");
      setPaymentMethod("CASH");
      await onRefresh(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const renderCategoryTile = (category) => (
    <button
      key={category.id}
      type="button"
      className="category-tile"
      onClick={() => {
        setSelectedCategory(category.id);
        setSearch("");
      }}
    >
      <span className="category-tile-initial" aria-hidden="true">
        {category.name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="category-tile-name">{category.name}</span>
      <span className="category-tile-meta">
        {category.count} {category.count === 1 ? "item" : "items"}
      </span>
    </button>
  );

  return (
    <div className="dashboard-wrap">
      <div className="pos-layout">
        <section className="panel catalog-panel">
          <div className="toolbar">
            <input
              type="text"
              className="input search-input"
              placeholder="Search items..."
              value={search}
              onChange={(event) => {
                const value = event.target.value;
                setSearch(value);
                if (value.trim()) setSelectedCategory("");
              }}
            />
            {selectedCategory ? (
              <div className="catalog-breadcrumb">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedCategory("")}
                >
                  ← Categories
                </button>
                <div className="catalog-breadcrumb-info">
                  <strong>{selectedCategoryName}</strong>
                  <span className="muted">
                    {visibleProducts.length}{" "}
                    {visibleProducts.length === 1 ? "item" : "items"}
                  </span>
                </div>
              </div>
            ) : (
              <div className="catalog-breadcrumb">
                <div className="catalog-breadcrumb-info">
                  <strong>{isSearching ? "Search Results" : "Categories"}</strong>
                  <span className="muted">
                    {isSearching
                      ? `${visibleProducts.length} ${
                          visibleProducts.length === 1 ? "item" : "items"
                        } found`
                      : "Tap a category to view its items"}
                  </span>
                </div>
              </div>
            )}
          </div>

          {showingCategories ? (
            categoryTiles.length === 0 ? (
              <div className="empty-state">
                <p>No items available right now.</p>
              </div>
            ) : walkinCategoryGroups ? (
              <div className="category-grid-rows">
                {walkinCategoryGroups.map((group) => (
                  <div
                    className={`category-grid${gridAlignClass}`}
                    key={group.type}
                  >
                    {group.tiles.map(renderCategoryTile)}
                  </div>
                ))}
              </div>
            ) : (
              <div className={`category-grid${gridAlignClass}`}>
                {orderedCategoryTiles.map(renderCategoryTile)}
              </div>
            )
          ) : visibleProducts.length === 0 ? (
            <div className="empty-state">
              <p>
                {isSearching
                  ? "No items match your search."
                  : "No items in this category."}
              </p>
            </div>
          ) : (
            <div className={`product-tile-grid${gridAlignClass}`} key={selectedCategory || "search"}>
              {isSearching && !selectedCategory
                ? productGroups.map((group) => (
                    <Fragment key={group.key}>
                      <div className="product-grid-divider">
                        <span>{group.name}</span>
                      </div>
                      {group.products.map(renderProductTile)}
                    </Fragment>
                  ))
                : visibleProducts.map(renderProductTile)}
            </div>
          )}
        </section>

        <div className="counter-sale-side">
          {needsLunchStaffName ? (
            <div className="lunch-staff-group">
              <div className="lunch-staff-row">
                <label className="field staff-field">
                  <span>Staff/s on Duty (Lunch Break)</span>
                  <input
                    className="input"
                    list="counter-lunch-staff-names"
                    placeholder="Staff name"
                    value={lunchStaffName}
                    onChange={(e) => onLunchStaffNameChange(e.target.value)}
                  />
                  <datalist id="counter-lunch-staff-names">
                    {lunchStaffNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </label>
                <button
                  type="button"
                  className={`btn ${
                    lunchStaffConfirmed ? "btn-success" : "btn-primary"
                  }`}
                  onClick={onConfirmLunchStaff}
                  disabled={!lunchStaffName.trim() || lunchStaffConfirmed}
                >
                  {lunchStaffConfirmed ? "Confirmed" : "Confirm"}
                </button>
              </div>
              <div className="alert info">
                Enter the staff handling this sale and press Confirm. Drinks
                start preparing at 1:00 PM.
              </div>
            </div>
          ) : (
            <div className="field staff-field">
              <span>Staff/s on Duty</span>
              <div
                className={`input staff-status${
                  staffOnDuty
                    ? cashierOvertime
                      ? " overtime"
                      : " active"
                    : " inactive"
                }`}
              >
                {staffOnDuty
                  ? cashierOvertime
                    ? `${staffOnDuty} — Overtime`
                    : staffOnDuty
                  : "No Staff Timed In"}
              </div>
            </div>
          )}
          {!needsLunchStaffName && !canSell && (
            <div className="alert error">A cashier must be timed in to sell.</div>
          )}

          <aside className="panel cart-panel">
            <div className="cart-header">
              <h2>Walk-in Order</h2>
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

            {error && <div className="alert error">{error}</div>}
            {notice && (
              <div className="counter-sale-notice" role="status" key={notice}>
                <div className="notice-content">
                  <span>{notice}</span>
                  <button
                    type="button"
                    className="notice-close"
                    onClick={() => setNotice("")}
                    aria-label="Dismiss notification"
                  >
                    ×
                  </button>
                </div>
                <div className="notice-life">
                  <span />
                </div>
              </div>
            )}

            <div className="cart-items">
              {cart.length === 0 ? (
                <p className="muted center">Tap items to add them here.</p>
              ) : (
                cart.map((item) => (
                  <div key={item.lineKey || item.product.id} className="cart-row">
                    <div className="cart-row-info">
                      <strong>{item.product.name}</strong>
                      {(item.size || item.options) && (
                        <span className="muted" style={{ fontSize: "0.8rem" }}>
                          {[item.size, item.options].filter(Boolean).join(" • ")}
                        </span>
                      )}
                      <span className="muted">
                        {formatMoney(item.unitPrice || item.product.price)} × {item.quantity}
                      </span>
                    </div>
                    <div className="cart-row-actions">
                      <div className="cart-row-actions-left">
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => changeQuantity(item.lineKey, -1)}
                        >
                          −
                        </button>
                        <span className="qty-value">{item.quantity}</span>
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => changeQuantity(item.lineKey, 1)}
                        >
                          +
                        </button>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <span className="line-total">
                          {formatMoney((item.unitPrice || item.product.price) * item.quantity)}
                        </span>
                        <button
                          type="button"
                          className="remove-btn"
                          onClick={() => changeQuantity(item.lineKey, -item.quantity)}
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

            <div className="checkout-box">
              {cart.length > 0 && (
                <div className="counter-sale-route-summary">
                  {hasPastry && (
                    <span className="counter-sale-route ready">Ready Now</span>
                  )}
                  {hasDrink && (
                    <span className="counter-sale-route barista">Order Queue</span>
                  )}
                </div>
              )}

              <div className="summary-row total">
                <span>Total</span>
                <span>{formatMoney(total)}</span>
              </div>

              <label className="field">
                <span>Order Type</span>
                <select
                  className="input"
                  value={orderType}
                  onChange={(event) => setOrderType(event.target.value)}
                >
                  <option value="DINE_IN">Dine In</option>
                  <option value="TAKE_OUT">Take Out</option>
                </select>
              </label>

              {hasDrink && (
                <label className="field">
                  <span>Customer Name (for Barista callout)</span>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. Maria"
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    required
                  />
                </label>
              )}

              <label className="field">
                <span>Payment Method</span>
                <select
                  className="input"
                  value={paymentMethod}
                  onChange={(event) => {
                    const next = event.target.value;
                    setPaymentMethod(next);
                    setError("");
                    if (next === "ONLINE") {
                      setCashAmount("");
                    } else {
                      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
                      setReceiptFile(null);
                      setReceiptPreviewUrl("");
                    }
                  }}
                >
                  <option value="CASH">Cash</option>
                  <option value="ONLINE">QR / GCash</option>
                </select>
              </label>

              {paymentMethod === "CASH" ? (
                <>
                  <label className="field">
                    <span>Amount Received</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input"
                      placeholder={total.toFixed(2)}
                      value={cashAmount}
                      onChange={(event) => setCashAmount(event.target.value)}
                    />
                  </label>

                  {walkinPrefs.quickCash && (
                    <div className="quick-cash-row">
                      <button
                        type="button"
                        className="pill"
                        onClick={() => setCashAmount(total.toFixed(2))}
                      >
                        Exact
                      </button>
                      {[100, 200, 500, 1000].map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          className="pill"
                          onClick={() => setCashAmount(String(bill))}
                        >
                          ₱{bill}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="summary-row">
                    <span>Change</span>
                    <span>{formatMoney(change)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="field">
                    <span>QR Payment Receipt (required)</span>
                    <label className="upload-dropzone" style={{ border: "2px dashed #f59e0b", background: "#fffbeb" }}>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleReceiptChange}
                      />
                      <strong style={{ color: "#d97706" }}>
                        {receiptFile ? receiptFile.name : "📷 Tap to Take / Upload Receipt Photo"}
                      </strong>
                      <span className="muted" style={{ fontSize: "0.85rem" }}>
                        Required for QR / GCash payment
                      </span>
                    </label>
                  </div>
                  {receiptPreviewUrl && (
                    <img
                      src={receiptPreviewUrl}
                      alt="Receipt preview"
                      style={{
                        width: "100%",
                        maxHeight: 180,
                        objectFit: "contain",
                        borderRadius: 8,
                        border: "1px solid #e5e7eb",
                      }}
                    />
                  )}
                  <p className="muted" style={{ marginTop: 0 }}>
                    QR walk-in orders are recorded only after a receipt photo is attached.
                  </p>
                </>
              )}

              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handleCompleteSale}
                disabled={
                  busy ||
                  !canSell ||
                  cart.length === 0 ||
                  (paymentMethod === "CASH" ? parsedCash < total : !receiptFile)
                }
              >
                {busy ? "Completing..." : "Complete Sale"}
              </button>
            </div>
          </aside>
        </div>
      </div>

      {customizingProduct && (
        <div
          className="modal-backdrop"
          onClick={() => setCustomizingProduct(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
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
          </div>
        </div>
      )}
    </div>
  );
}
