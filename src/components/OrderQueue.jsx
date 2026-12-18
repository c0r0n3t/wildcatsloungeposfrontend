import { useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import { subscribeToServerEvents } from "../api/serverEvents";
import {
  formatStaffOnDuty,
  getTodayIso,
  isLunchBreakAt,
  isOrderHeldForLunch,
  isCover,
  isOvertime,
} from "../utils/staffStatus";

const formatMoney = (value) => `₱${Number(value || 0).toFixed(2)}`;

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

const isWalkIn = (order) =>
  order.orderSource === "COUNTER_SALE" ||
  (!order.orderSource &&
    String(order.customerName || "").toUpperCase() === "WALK-IN");

const getOrderTypeLabel = (order) =>
  isWalkIn(order) ? "Walk-in Order" : "Online Order";

export default function OrderQueue({
  orders,
  onRefresh,
  loading = false,
  activeShifts = null,
  todayShifts = [],
  attendanceRecords = [],
}) {
  const [completingId, setCompletingId] = useState(null);
  const [notifyingId, setNotifyingId] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [error, setError] = useState("");
  const [staff2, setStaff2] = useState("");
  const [staffOnDuty, setStaffOnDuty] = useState("");
  const [baristaOvertime, setBaristaOvertime] = useState(false);
  const [baristaCover, setBaristaCover] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [staffLoading, setStaffLoading] = useState(
    activeShifts === undefined && todayShifts.length === 0
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedOrder) return;
    const updated = orders.find((order) => order.id === selectedOrder.id);
    if (updated) setSelectedOrder(updated);
  }, [orders, selectedOrder?.id]);

  useEffect(() => {
    let cancelled = false;
    const syncActiveBarista = async () => {
      let name = "";
      try {
        const active =
          activeShifts !== null
            ? activeShifts
            : await posApi.getActiveShifts();
        if (cancelled) return;
        name = active?.staff2 || active?.staff1 || "";
        setStaff2(name);
        setStaffOnDuty(formatStaffOnDuty(active));
      } catch {
        if (!cancelled) {
          setStaff2("");
          setStaffOnDuty("");
        }
      } finally {
        if (!cancelled) setStaffLoading(false);
      }

      try {
        if (!name) {
          if (!cancelled) {
            setBaristaOvertime(false);
            setBaristaCover(false);
          }
          return;
        }
        const shifts =
          todayShifts && todayShifts.length > 0
            ? todayShifts
            : await posApi.getShifts(getTodayIso());
        const attendance =
          attendanceRecords && attendanceRecords.length > 0
            ? attendanceRecords
            : await posApi.getAttendance();
        if (cancelled) return;
        setBaristaOvertime(isOvertime(name, shifts || [], attendance || []));
        setBaristaCover(isCover(name, shifts || [], attendance || []));
      } catch {
        if (!cancelled) {
          setBaristaOvertime(false);
          setBaristaCover(false);
        }
      }
    };
    syncActiveBarista();
    const unsubscribe = subscribeToServerEvents(
      "/api/stream/staff",
      "attendance-updated",
      () => syncActiveBarista()
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeShifts, todayShifts, attendanceRecords]);

  const paidOrders = [...orders]
    .filter((o) => o.status === "PAID" || o.status === "READY")
    .sort(
      (a, b) =>
        new Date(a.paidAt || a.createdAt) - new Date(b.paidAt || b.createdAt)
    );

  const awaitingPayment = [...orders]
    .filter((o) => o.status === "PENDING_PAYMENT")
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  const recentlyCompleted = orders
    .filter(
      (o) =>
        o.status === "COMPLETED" && isToday(o.completedAt || o.createdAt)
    )
    .sort(
      (a, b) =>
        new Date(b.completedAt || b.createdAt) -
        new Date(a.completedAt || a.createdAt)
    )
    .slice(0, 6);

  const lunchBreak = isLunchBreakAt(new Date(now));
  const canPrepare = Boolean(staff2) || lunchBreak;
  const isHeld = (order) => isOrderHeldForLunch(order, now);
  const selectedHeld = selectedOrder ? isHeld(selectedOrder) : false;

  const handleNotify = async (id) => {
    if (staffLoading) return;
    if (!canPrepare) {
      setError("No barista is timed in.");
      return;
    }
    if (isHeld(orders.find((order) => order.id === id))) {
      setError("Orders are held until 1:00 PM during lunch break.");
      return;
    }
    setNotifyingId(id);
    setError("");
    try {
      await posApi.notifyOrder(id, staff2);
      await onRefresh(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setNotifyingId(null);
    }
  };

  const handleComplete = async (id) => {
    if (staffLoading) return;
    if (!canPrepare) {
      setError("No barista is timed in.");
      return;
    }
    if (isHeld(orders.find((order) => order.id === id))) {
      setError("Orders are held until 1:00 PM during lunch break.");
      return;
    }
    setCompletingId(id);
    setError("");
    try {
      await posApi.completeOrder(id, staff2);
      await onRefresh(false);
      setSelectedOrder(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setCompletingId(null);
    }
  };

  return (
    <div className="barista-wrap">
      {error && <div className="alert error">{error}</div>}

      <div className="staff-field staff-field-standalone">
        <div className="field">
          <span>Staff/s on Duty</span>
          {staffLoading ? (
            <div
              className="input skeleton-block"
              style={{ minHeight: "42px", width: "100%" }}
            />
          ) : (
            <div
              className={`input staff-status${
                staffOnDuty
                  ? baristaOvertime
                    ? " overtime"
                    : baristaCover
                      ? " cover"
                      : " active"
                  : " inactive"
              }`}
            >
              {staffOnDuty
                ? baristaOvertime
                  ? `${staffOnDuty} — Overtime`
                  : baristaCover
                    ? `${staffOnDuty} — Cover Shift`
                    : staffOnDuty
                : lunchBreak
                ? "Lunch Break — No Staff Timed In"
                : "No Staff Timed In"}
            </div>
          )}
        </div>
      </div>

      <section>
        <div className="section-heading">
          <h2>Active Orders ({paidOrders.length})</h2>
          <span className="muted">
            Notify the customer when ready, then mark the order completed.
          </span>
        </div>

        {loading ? (
          <div className="barista-grid" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <article key={i} className="panel barista-card skeleton-block" style={{ minHeight: "220px" }} />
            ))}
          </div>
        ) : paidOrders.length === 0 ? (
          <div className="panel empty-state">
            <p>No paid orders in the order queue right now.</p>
          </div>
        ) : (
          <div className="barista-grid">
            {paidOrders.map((order) => (
              <article
                key={order.id}
                className="panel barista-card barista-card-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedOrder(order)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedOrder(order);
                  }
                }}
              >
                <div className="barista-card-head">
                  <div>
                    <span className="muted">Customer Name</span>
                    <h3 className="customer-callout">{order.customerName}</h3>
                    <span className="order-type-label">
                      Order Type: <strong>{getOrderTypeLabel(order)}</strong>
                    </span>
                  </div>
                  <span
                    className={`badge ${
                      isHeld(order)
                        ? "warning"
                        : order.status === "READY"
                        ? "success"
                        : "info"
                    }`}
                  >
                    {isHeld(order) ? "HELD UNTIL 1 PM" : order.status}
                  </span>
                </div>

                <p className="muted">
                  {order.orderNumber} • Paid{" "}
                  {order.paidAt
                    ? new Date(order.paidAt).toLocaleTimeString()
                    : ""}
                </p>

                <ul className="barista-items">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      <span className="qty-chip">{item.quantity}×</span>
                      <div className="barista-item-text">
                        <strong>
                          {item.productName}
                          {item.size ? ` (${item.size})` : ""}
                        </strong>
                        {item.options && (
                          <span className="item-options">{item.options}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                <span className="muted barista-card-hint">
                  {isHeld(order)
                    ? "Preparation resumes at 1:00 PM"
                    : "Tap to view details & mark completed"}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      {awaitingPayment.length > 0 && (
        <section>
          <div className="section-heading">
            <h2>Incoming — Awaiting Counter Payment ({awaitingPayment.length})</h2>
            <span className="muted">
              Finalized by customers; moves to Ready to Prepare once Cashier
              marks Paid.
            </span>
          </div>
          <div className="barista-grid">
            {awaitingPayment.map((order) => (
              <article
                key={order.id}
                className="panel barista-card awaiting-card barista-card-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedOrder(order)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedOrder(order);
                  }
                }}
              >
                <div className="barista-card-head">
                  <div>
                    <span className="muted">Customer Name</span>
                    <h3 className="customer-callout">{order.customerName}</h3>
                  </div>
                  <span className="badge warning">PENDING PAYMENT</span>
                </div>
                <p className="muted">
                  {order.orderNumber} • {order.paymentMethod}
                </p>
                <ul className="barista-items">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      <span className="qty-chip">{item.quantity}×</span>
                      <div className="barista-item-text">
                        <strong>
                          {item.productName}
                          {item.size ? ` (${item.size})` : ""}
                        </strong>
                        {item.options && (
                          <span className="item-options">{item.options}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}

      {recentlyCompleted.length > 0 && (
        <section className="panel">
          <h2>Recently Completed</h2>
          <div className="completed-list">
            {recentlyCompleted.map((order) => (
              <div
                key={order.id}
                className="completed-row completed-row-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedOrder(order)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedOrder(order);
                  }
                }}
              >
                <div>
                  <strong>{order.customerName}</strong>{" "}
                  <span className="muted">({order.orderNumber})</span>
                </div>
                <span className="badge success">COMPLETED</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {selectedOrder && (
        <div className="modal-backdrop" onClick={() => setSelectedOrder(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{selectedOrder.customerName}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedOrder(null)}
              >
                Close
              </button>
            </div>

            <p className="muted">
              {selectedOrder.orderNumber} •{" "}
              {selectedOrder.orderType === "TAKE_OUT" ? "Take Out" : "Dine In"} •{" "}
              {selectedOrder.paymentMethod}
            </p>

            <div className="receipt-lines">
              {selectedOrder.items.map((item) => (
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

            <div className="summary-row total">
              <span>Total</span>
              <span>{formatMoney(selectedOrder.totalAmount)}</span>
            </div>

            {selectedHeld && (
              <div className="alert info">
                Held for lunch break. Preparation resumes at 1:00 PM.
              </div>
            )}

            {selectedOrder.status === "PAID" ||
            selectedOrder.status === "READY" ? (
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setSelectedOrder(null)}
                >
                  Close
                </button>
                {selectedOrder.status === "PAID" && !isWalkIn(selectedOrder) && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleNotify(selectedOrder.id)}
                    disabled={
                      !canPrepare ||
                      selectedHeld ||
                      notifyingId === selectedOrder.id
                    }
                    title={
                      selectedHeld
                        ? "Held until 1:00 PM"
                        : !canPrepare
                        ? "No barista timed in"
                        : ""
                    }
                  >
                    {notifyingId === selectedOrder.id
                      ? "Notifying..."
                      : "Notify Customer"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={() => handleComplete(selectedOrder.id)}
                  disabled={
                    !canPrepare ||
                    selectedHeld ||
                    completingId === selectedOrder.id
                  }
                  title={
                    selectedHeld
                      ? "Held until 1:00 PM"
                      : !canPrepare
                      ? "No barista timed in"
                      : ""
                  }
                >
                  {completingId === selectedOrder.id
                    ? "Completing..."
                    : "Mark Completed"}
                </button>
              </div>
            ) : (
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => setSelectedOrder(null)}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
