import { useCallback, useEffect, useMemo, useState } from "react";
import { posApi } from "../api/posApi";
import { subscribeToServerEvents } from "../api/serverEvents";
import {
  formatStaffOnDuty,
  getScheduledStaffNames,
  getTodayIso,
  isLunchBreakAt,
  isCover,
  isOvertime,
} from "../utils/staffStatus";
import CounterSale from "./CounterSale";
import DatePicker from "./DatePicker";
import FilterSelect from "./FilterSelect";
import OrderHistory from "./OrderHistory";
import Toast, { ToastContainer } from "./Toast";

const formatMoney = (value) => "\u20B1" + Number(value || 0).toFixed(2);

const toIsoDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const formatRangeDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

const getPeriodRange = (mode, selectedDate) => {
  const selected = new Date(`${selectedDate}T00:00:00`);
  if (mode === "day") {
    return {
      start: selectedDate,
      end: selectedDate,
      label: formatRangeDate(selectedDate),
      noun: "day",
    };
  }
  if (mode === "month") {
    const start = new Date(selected.getFullYear(), selected.getMonth(), 1);
    const end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      label: selected.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      }),
      noun: "month",
    };
  }
  const day = selected.getDay();
  const diff = selected.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(selected.getFullYear(), selected.getMonth(), diff);
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  return {
    start: toIsoDate(monday),
    end: toIsoDate(friday),
    label: `${formatRangeDate(toIsoDate(monday))} - ${formatRangeDate(
      toIsoDate(friday)
    )}`,
    noun: "week",
  };
};

const getMinutesWaiting = (createdAt) => {
  const diffMs = Date.now() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
};

const isToday = (value) => {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
};

function PendingOrderCard({ order, onUpdated, staff1 }) {
  const [method, setMethod] = useState(order.paymentMethod || "CASH");
  const [cashAmount, setCashAmount] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setReceiptFile(file);
    setPreviewUrl(file ? URL.createObjectURL(file) : "");
    setError("");
  };

  const lunchBreak = isLunchBreakAt(new Date(now));
  const canPay = Boolean(staff1);
  const parsedCash = Number(cashAmount || 0);
  const total = Number(order.totalAmount || 0);
  const change = Math.max(0, parsedCash - total);
  const minutesWaiting = getMinutesWaiting(order.createdAt);

  const handleCashSubmit = async (e) => {
    e.preventDefault();
    if (!canPay) {
      setError("Confirm the staff handling payment first.");
      return;
    }
    if (parsedCash < total) {
      setError(`Amount paid must be at least ${formatMoney(total)}.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await posApi.payCash(order.id, Number(parsedCash.toFixed(2)), staff1);
      await onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOnlineSubmit = async (e) => {
    e.preventDefault();
    if (!canPay) {
      setError("Confirm the staff handling payment first.");
      return;
    }
    if (!receiptFile) {
      setError("Please take or upload a photo of the customer's receipt.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await posApi.payOnline(order.id, receiptFile, total, staff1);
      await onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const [confirmCancel, setConfirmCancel] = useState(false);

  const handleVoid = async () => {
    setBusy(true);
    setError("");
    setConfirmCancel(false);
    try {
      await posApi.voidOrder(order.id);
      await onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="panel pending-card">
      <div className="pending-header">
        <div>
          <span className="badge warning">
            PENDING PAYMENT • {minutesWaiting}m ago
          </span>
          <h3>{order.customerName}</h3>
          <span className="muted">
            {order.orderNumber} • {" "}
            {new Date(order.createdAt).toLocaleTimeString()}
          </span>
        </div>
        <div className="pending-total">
          <span className="muted">Total</span>
          <strong>{formatMoney(order.totalAmount)}</strong>
        </div>
      </div>

      <div className="receipt-lines">
        {order.items.map((item) => (
          <div key={item.id} className="summary-row">
            <div>
              <span>
                {item.quantity} × {item.productName}
                {item.size ? ` (${item.size})` : ""}
              </span>
              {item.options && <div className="item-options">{item.options}</div>}
            </div>
            <span>{formatMoney(item.subtotal)}</span>
          </div>
        ))}
      </div>

      <div className="method-toggle">
        <button
          type="button"
          className={`pill ${method === "CASH" ? "active" : ""}`}
          onClick={() => {
            setMethod("CASH");
            setError("");
          }}
        >
          Cash Payment
        </button>
        <button
          type="button"
          className={`pill ${method === "ONLINE" ? "active" : ""}`}
          onClick={() => {
            setMethod("ONLINE");
            setError("");
          }}
        >
          Online QR + Receipt Photo
        </button>
      </div>

      {error && <div className="alert error">{error}</div>}
      {!canPay && (
        <div className="alert info">
          {lunchBreak
            ? "Lunch break: enter the staff handling payment and press Confirm. Drinks start preparing at 1:00 PM."
            : "No cashier is timed in. Payment is disabled."}
        </div>
      )}

      {method === "CASH" ? (
        <form className="stack-form" onSubmit={handleCashSubmit}>
          <label className="field">
            <span>Cash Received (₱)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder={total.toFixed(2)}
              value={cashAmount}
              onChange={(e) => setCashAmount(e.target.value)}
              required
            />
          </label>
          <div className="quick-cash-row">
            <button
              type="button"
              className="chip-btn"
              onClick={() => setCashAmount(total.toFixed(2))}
            >
              Exact
            </button>
            {[100, 200, 500, 1000].map((bill) => (
              <button
                key={bill}
                type="button"
                className="chip-btn"
                onClick={() => setCashAmount(String(bill))}
              >
                ₱{bill}
              </button>
            ))}
          </div>
          <div className="summary-row">
            <span>Change</span>
            <strong>{formatMoney(change)}</strong>
          </div>
          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !canPay}
              title={!canPay ? "No cashier timed in" : ""}
            >
              {busy ? "Updating..." : "Confirm Cash & Mark PAID"}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmCancel(true)}
              disabled={busy}
            >
              Cancel Order
            </button>
          </div>
        </form>
      ) : (
        <form className="stack-form" onSubmit={handleOnlineSubmit}>
          <label className="upload-dropzone">
            <strong>
              {receiptFile
                ? receiptFile.name
                : "Tap to Take / Upload Receipt Photo"}
            </strong>
            <span className="muted">
              Supports camera capture or PNG/JPG image
            </span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
            />
          </label>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Receipt preview"
              className="receipt-preview"
            />
          )}
          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !canPay}
              title={!canPay ? "No cashier timed in" : ""}
            >
              {busy ? "Uploading..." : "Upload Receipt & Mark PAID"}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmCancel(true)}
              disabled={busy}
            >
              Cancel Order
            </button>
          </div>
        </form>
      )}

      {confirmCancel && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmCancel(false)}
        >
          <div
            className="modal modal-compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Confirm Cancel Order</h3>
            </div>
            <p className="muted">
              Are you sure you want to cancel order <strong>{order.orderNumber}</strong> ({order.customerName})? This action will void the order.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmCancel(false)}
                disabled={busy}
              >
                Back
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleVoid}
                disabled={busy}
              >
                {busy ? "Cancelling..." : "Yes, Cancel Order"}
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

export function SalesSummaryPanel({ canPickDate = true }) {
  const [rangeMode, setRangeMode] = useState("day");
  const [date, setDate] = useState(getTodayIso);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const range = useMemo(() => getPeriodRange(rangeMode, date), [rangeMode, date]);

  const fetchSummary = useCallback(async (startDate, endDate) => {
    setLoading(true);
    setError("");
    try {
      const data = await posApi.getSalesSummaryRange(startDate, endDate);
      setSummary(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSummary(range.start, range.end);
  }, [range, fetchSummary]);

  return (
    <section className="panel summary-panel">
      <div className="section-heading summary-heading">
        <div className="summary-heading-copy">
          <h2>End-of-Day Sales Summary</h2>
          <span className="muted">
            Sales totals for the selected period.
          </span>
        </div>
        <div className="form-actions summary-controls">
          {canPickDate && (
            <>
              <div className="field">
                <span>Filter</span>
                <FilterSelect
                  value={rangeMode}
                  onChange={setRangeMode}
                  options={[
                    { value: "day", label: "Day of" },
                    { value: "week", label: "Week of" },
                    { value: "month", label: "Month of" },
                  ]}
                />
              </div>
              <div className="field">
                <span>
                  {rangeMode === "day"
                    ? "Date"
                    : rangeMode === "month"
                      ? "Month Of"
                      : "Week Of"}
                </span>
                <DatePicker
                  value={date}
                  onChange={setDate}
                  mode={rangeMode}
                  triggerLabel={range.label}
                  rangeStart={range.start}
                  rangeEnd={range.end}
                />
              </div>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => fetchSummary(range.start, range.end)}
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}

      {loading && !summary ? (
        <div className="summary-content">
          <div className="kpi-grid">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="kpi-card skeleton-block" style={{ minHeight: "110px" }} />
            ))}
          </div>
          <h3>Top Selling Items</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Quantity Sold</th>
                  <th>Revenue</th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3].map((i) => (
                  <tr key={i}>
                    <td><div className="skeleton-block" style={{ width: "120px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                    <td><div className="skeleton-block" style={{ width: "80px", height: "20px" }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : summary && (
        <div className="summary-content">
          <div className="kpi-grid">
            <div className="kpi-card highlight">
              <span className="kpi-label">Gross Sales ({range.label})</span>
              <span className="kpi-value">
                {formatMoney(summary.grossSalesTotal)}
              </span>
              <span className="muted">
                {summary.totalPaidOrders} paid order(s)
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Cash Payments</span>
              <span className="kpi-value">
                {formatMoney(summary.cashSalesTotal)}
              </span>
              <span className="muted">{summary.cashOrdersCount} order(s)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Online QR Payments</span>
              <span className="kpi-value">
                {formatMoney(summary.onlineSalesTotal)}
              </span>
              <span className="muted">
                {summary.onlineOrdersCount} order(s)
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Order Breakdown</span>
              <div className="breakdown-list">
                <span>Completed: {summary.completedOrders}</span>
                <span>In Barista: {summary.awaitingBaristaOrders}</span>
                <span>Pending: {summary.pendingPaymentOrders}</span>
                <span>Void / Expired: {summary.voidedOrExpiredOrders}</span>
              </div>
            </div>
          </div>

          <h3>Top Selling Items</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Quantity Sold</th>
                  <th>Revenue</th>
                </tr>
              </thead>
              <tbody>
                {summary.topItems.length === 0 ? (
                  <tr>
                    <td colSpan="3" className="center muted">
                      No paid sales recorded for {range.label}.
                    </td>
                  </tr>
                ) : (
                  summary.topItems.map((item) => (
                    <tr key={item.productName}>
                      <td>
                        <strong>{item.productName}</strong>
                      </td>
                      <td>{item.quantitySold}</td>
                      <td>{formatMoney(item.revenue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export default function CashierDashboard({
  products,
  categories,
  orders,
  orderDashboard,
  onRefresh,
  loading = false,
  preferences,
  subTab,
  onSubTabChange,
  onOpenAttendance,
}) {
  const [cleanupNotice, setCleanupNotice] = useState("");
  const [cleaningUp, setCleaningUp] = useState(false);
  const [staff1, setStaff1] = useState("");
  const [staffOnDuty, setStaffOnDuty] = useState("");
  const [cashierOvertime, setCashierOvertime] = useState(false);
  const [cashierCover, setCashierCover] = useState(false);
  const [staffLoading, setStaffLoading] = useState(true);
  const [initialOrdersDone, setInitialOrdersDone] = useState(!loading);
  const [lunchStaffName, setLunchStaffName] = useState("");
  const [lunchStaffNames, setLunchStaffNames] = useState([]);
  const [lunchStaffConfirmed, setLunchStaffConfirmed] = useState(false);
  const [staffNameNoticeDismissed, setStaffNameNoticeDismissed] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [orderRefreshToken, setOrderRefreshToken] = useState(0);

  useEffect(() => {
    if (!loading) setInitialOrdersDone(true);
  }, [loading]);

  const dashboardLoading = staffLoading || !initialOrdersDone;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const syncActiveCashier = async () => {
      // The walk-in gate only needs to know who is timed in. Resolve that
      // first so the screen can render without waiting on schedule data.
      let name = "";
      try {
        const active = await posApi.getActiveShifts();
        if (cancelled) return;
        name = active?.staff1 || active?.staff2 || "";
        setStaff1(name);
        setStaffOnDuty(formatStaffOnDuty(active));
      } catch {
        if (!cancelled) {
          setStaff1("");
          setStaffOnDuty("");
        }
      } finally {
        if (!cancelled) setStaffLoading(false);
      }

      // Overtime/cover labels are secondary, so load them after the gate is
      // clear and never let a failure here block the ordering screen.
      try {
        if (!name) {
          if (!cancelled) {
            setCashierOvertime(false);
            setCashierCover(false);
          }
          return;
        }
        const today = getTodayIso();
        const [shifts, attendance] = await Promise.all([
          posApi.getShifts(today),
          posApi.getAttendance(),
        ]);
        if (cancelled) return;
        setCashierOvertime(isOvertime(name, shifts || [], attendance || []));
        setCashierCover(isCover(name, shifts || [], attendance || []));
      } catch {
        if (!cancelled) {
          setCashierOvertime(false);
          setCashierCover(false);
        }
      }
    };
    syncActiveCashier();
    const unsubscribe = subscribeToServerEvents(
      "/api/stream/staff",
      "attendance-updated",
      () => syncActiveCashier()
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    posApi
      .getAllShifts()
      .then((shifts) => {
        if (!cancelled) setLunchStaffNames(getScheduledStaffNames(shifts || []));
      })
      .catch(() => {
        if (!cancelled) setLunchStaffNames([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCleanupUnpaid = async () => {
    setCleaningUp(true);
    setCleanupNotice("");
    try {
      const res = await posApi.cleanupUnpaidOrders();
      const count = res?.expiredCount ?? 0;
      setCleanupNotice(
        count > 0
          ? `Expired ${count} unpaid order(s) older than 15 minutes and restored stock.`
          : "No unpaid orders have exceeded the 15-minute timeout."
      );
      await onRefresh(false);
      setOrderRefreshToken((v) => v + 1);
    } catch (err) {
      setCleanupNotice(err.message);
    } finally {
      setCleaningUp(false);
    }
  };

  useEffect(() => {
    if (subTab !== "counter" && subTab !== "walk-in") return;
    return subscribeToServerEvents(
      "/api/stream/staff",
      "orders-updated",
      () => onRefresh(true)
    );
  }, [subTab, onRefresh]);

  const lunchBreak = isLunchBreakAt(new Date(now));
  const needsLunchStaffName = lunchBreak && !staff1;
  const lunchStaffNameValid = lunchStaffNames.some(
    (name) =>
      name.toLowerCase() === lunchStaffName.trim().toLowerCase()
  );
  const paymentStaff1 =
    staff1 ||
    (needsLunchStaffName && lunchStaffConfirmed && lunchStaffNameValid
      ? lunchStaffName.trim()
      : "");
  const showStaffNameNotice =
    needsLunchStaffName &&
    Boolean(lunchStaffName.trim()) &&
    !lunchStaffNameValid &&
    !staffNameNoticeDismissed;

  const handleLunchStaffNameChange = (value) => {
    setLunchStaffName(value);
    setLunchStaffConfirmed(false);
    setStaffNameNoticeDismissed(true);
  };

  const handleConfirmLunchStaff = () => {
    if (!lunchStaffNameValid) {
      setLunchStaffConfirmed(false);
      setStaffNameNoticeDismissed(false);
      return;
    }
    setLunchStaffConfirmed(true);
    setStaffNameNoticeDismissed(true);
  };

  useEffect(() => {
    if (!showStaffNameNotice) return undefined;
    const timer = setTimeout(() => setStaffNameNoticeDismissed(true), 4000);
    return () => clearTimeout(timer);
  }, [showStaffNameNotice, lunchStaffName]);

  const pendingOrders = orders.filter((o) => o.status === "PENDING_PAYMENT");
  const paidOrders = orders.filter(
    (o) => o.status === "PAID" || o.status === "READY"
  );
  const completedCount = orderDashboard?.completedToday ?? 0;
  const totalSales = Number(orderDashboard?.collectedSalesToday ?? 0);

  return (
    <div className="dashboard-wrap">
      {showStaffNameNotice && (
        <ToastContainer>
          <Toast
            message="Name must match a staff member."
            onClose={() => setStaffNameNoticeDismissed(true)}
          />
        </ToastContainer>
      )}

      {subTab !== "walk-in" && subTab !== "counter" && subTab !== "orders" && subTab !== "qr" && subTab !== "summary" &&
        (dashboardLoading ? (
          <div className="kpi-grid" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="kpi-card skeleton-block"
                style={{ minHeight: "110px" }}
              />
            ))}
          </div>
        ) : (
          <div className="kpi-grid">
            <div className="kpi-card highlight">
              <span className="kpi-label">Awaiting Payment</span>
              <span className="kpi-value">{pendingOrders.length}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">In Order Queue</span>
              <span className="kpi-value">{paidOrders.length}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Completed Orders</span>
              <span className="kpi-value">{completedCount}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Collected Sales</span>
              <span className="kpi-value">{formatMoney(totalSales)}</span>
            </div>
          </div>
        ))}

      {subTab !== "walk-in" && (
        <div className="subnav">
          <button
            type="button"
            className={`pill ${subTab === "counter" ? "active" : ""}`}
            onClick={() => onSubTabChange("counter")}
          >
            Counter Queue ({pendingOrders.length})
          </button>
          <button
            type="button"
            className={`pill ${subTab === "summary" ? "active" : ""}`}
            onClick={() => onSubTabChange("summary")}
          >
            Sales Summary
          </button>
          <button
            type="button"
            className={`pill ${subTab === "orders" ? "active" : ""}`}
            onClick={() => onSubTabChange("orders")}
          >
            All Orders
          </button>
          <span className="muted subnav-note">
            In Order Queue: <strong>{paidOrders.length}</strong> paid
          </span>
        </div>
      )}

      {subTab === "counter" && (
        <section>
          <div className="counter-toolbar">
            {dashboardLoading ? (
              <div className="field staff-field">
                <span>Staff/s on Duty</span>
                <div
                  className="input skeleton-block"
                  style={{ minHeight: "42px", width: "100%" }}
                />
              </div>
            ) : needsLunchStaffName ? (
              <div className="lunch-staff-group">
                <div className="lunch-staff-row">
                  <label className="field staff-field">
                    <span>Staff/s on Duty (Lunch Break)</span>
                    <input
                      className="input"
                      list="lunch-staff-names"
                      placeholder="Staff name"
                      value={lunchStaffName}
                      onChange={(e) =>
                        handleLunchStaffNameChange(e.target.value)
                      }
                    />
                    <datalist id="lunch-staff-names">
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
                    onClick={handleConfirmLunchStaff}
                    disabled={!lunchStaffName.trim() || lunchStaffConfirmed}
                  >
                    {lunchStaffConfirmed ? "Confirmed" : "Confirm"}
                  </button>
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
                        : cashierCover
                          ? " cover"
                          : " active"
                      : " inactive"
                  }`}
                >
                  {staffOnDuty
                    ? cashierOvertime
                      ? `${staffOnDuty} - Overtime`
                      : cashierCover
                        ? `${staffOnDuty} - Cover Shift`
                        : staffOnDuty
                    : "No Staff Timed In"}
                </div>
              </div>
            )}
            <div className="counter-toolbar-actions">
              <span className="muted">
                Unpaid orders automatically expire after 15 minutes and return
                items to stock.
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleCleanupUnpaid}
                disabled={cleaningUp}
              >
                {cleaningUp ? "Cleaning..." : "Clean Up Unpaid (15m+)"}
              </button>
            </div>
          </div>

          {cleanupNotice && <div className="alert info">{cleanupNotice}</div>}

          {dashboardLoading ? (
            <div className="pending-grid" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="panel skeleton-block"
                  style={{ minHeight: "220px" }}
                />
              ))}
            </div>
          ) : pendingOrders.length === 0 ? (
            <div className="panel empty-state">
              <p>No orders waiting for payment right now.</p>
              <p className="muted">
                Orders placed by customers from the QR Menu appear here
                automatically.
              </p>
            </div>
          ) : (
            <div className="pending-grid">
              {pendingOrders.map((order) => (
                <PendingOrderCard
                  key={order.id}
                  order={order}
                  staff1={paymentStaff1}
                  onUpdated={() => onRefresh(false)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === "walk-in" && staffLoading && (
        <div className="status-tracker-wrap">
          <section className="panel qr-lock-card">
            <span className="menu-loading-spinner" aria-hidden="true" />
            <h2>Checking Staff On Duty...</h2>
            <p className="muted">Please wait a moment.</p>
          </section>
        </div>
      )}

      {subTab === "walk-in" && !staffLoading && !staff1 && !needsLunchStaffName && (
        <div className="status-tracker-wrap">
          <section className="panel qr-lock-card">
            <span className="badge warning">WALK-IN ORDER</span>
            <h2>No Staff Timed In</h2>
            <p className="muted">
              A staff member must be timed in before walk-in orders can be
              taken.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenAttendance}
            >
              Go to Time In / Out
            </button>
          </section>
        </div>
      )}

      {subTab === "walk-in" &&
        !staffLoading &&
        (staff1 || needsLunchStaffName) && (
          <CounterSale
            products={products}
            categories={categories}
            onRefresh={onRefresh}
            preferences={preferences}
            initialStaff1={staff1}
            initialStaffOnDuty={staffOnDuty}
            initialCashierOvertime={cashierOvertime}
            lunchStaffName={lunchStaffName}
            lunchStaffNames={lunchStaffNames}
            lunchStaffConfirmed={lunchStaffConfirmed}
            onLunchStaffNameChange={handleLunchStaffNameChange}
            onConfirmLunchStaff={handleConfirmLunchStaff}
          />
        )}

      {subTab === "summary" && <SalesSummaryPanel canPickDate={false} />}

      {subTab === "orders" && (
        <OrderHistory onRefresh={() => { onRefresh(false); setOrderRefreshToken((v) => v + 1); }} refreshToken={orderRefreshToken} todayOnly={true} />
      )}

    </div>
  );
}



