import { useCallback, useEffect, useState } from "react";
import { BACKEND_BASE, posApi } from "../api/posApi";

const formatMoney = (value) => "\u20B1" + Number(value || 0).toFixed(2);

const formatDateTime = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yy = String(date.getFullYear()).slice(-2);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return `${dd}/${mm}/${yy} ${time}`;
};

const SUGGESTED_VOID_REASONS = [
  "Customer changed mind",
  "Wrong item ordered",
  "Incorrect payment / pricing",
  "Duplicate order",
  "Customer left / no show",
];

const badgeForStatus = (status) => {
  if (status === "COMPLETED" || status === "READY") return "success";
  if (status === "PAID") return "info";
  if (status === "PENDING_PAYMENT") return "warning";
  return "danger";
};

export default function OrderHistory({ onRefresh, refreshToken = 0, todayOnly = false }) {
  const [orders, setOrders] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [page, setPage] = useState(0);
  const [detailOrder, setDetailOrder] = useState(null);
  const [receiptModalOrder, setReceiptModalOrder] = useState(null);
  const [voidRequestOrder, setVoidRequestOrder] = useState(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidRequestTicket, setVoidRequestTicket] = useState(null);
  const [pendingTickets, setPendingTickets] = useState({});
  const [error, setError] = useState("");
  const [visibleCount, setVisibleCount] = useState(10);
  const [loading, setLoading] = useState(false);

  const loadPendingTickets = useCallback(async () => {
    try {
      const data = await posApi.getVoidTickets("PENDING");
      const byOrder = {};
      (data || []).forEach((ticket) => {
        byOrder[ticket.orderId] = ticket;
      });
      setPendingTickets(byOrder);
    } catch {
      setPendingTickets({});
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      if (todayOnly) {
        // Use paged fetches so "All Orders" isn't capped by the backend's default page size.
        const pageSize = 100;
        let currentPage = 0;
        let total = Infinity;
        const all = [];

        while (currentPage * pageSize < total) {
          const data = await posApi.getOrdersPage(currentPage, pageSize);
          const items = Array.isArray(data?.items) ? data.items : [];
          total = Number.isFinite(Number(data?.totalItems)) ? Number(data.totalItems) : items.length;
          all.push(...items);
          if (items.length === 0) break;
          currentPage += 1;
        }

        const todayLabel = new Date().toDateString();
        const todaysOrders = all.filter(
          (order) => order.createdAt && new Date(order.createdAt).toDateString() === todayLabel
        );
        todaysOrders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        setOrders(todaysOrders);
        setTotalItems(todaysOrders.length);
      } else {
        const data = await posApi.getOrdersPage(page, visibleCount);
        setOrders(data?.items || []);
        setTotalItems(data?.totalItems || 0);
      }
      setError("");
    } catch (err) {
      setError(err.message);
      setOrders([]);
      setTotalItems(0);
    } finally {
      setLoading(false);
    }
  }, [page, visibleCount, todayOnly]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders, refreshToken]);

  useEffect(() => {
    loadPendingTickets();
  }, [loadPendingTickets, refreshToken]);

  const openVoidModal = (order) => {
    setVoidRequestOrder(order);
    setVoidReason("");
    setVoidRequestTicket(null);
    setError("");
  };

  const openViewRequest = (ticket) => {
    setVoidRequestOrder(ticket.order || null);
    setVoidReason(ticket.reason || "");
    setVoidRequestTicket(ticket);
    setError("");
  };

  const handleCancelVoidRequest = async () => {
    if (!voidRequestTicket) return;
    setError("");
    try {
      await posApi.cancelVoidTicket(voidRequestTicket.id);
      setVoidRequestOrder(null);
      setVoidRequestTicket(null);
      setVoidReason("");
      await loadPendingTickets();
      await loadOrders();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleVoidRequest = async (e) => {
    e.preventDefault();
    if (!voidRequestOrder) return;
    setError("");
    try {
      await posApi.requestVoid(
        voidRequestOrder.id,
        voidReason,
        voidRequestOrder.staff1 || ""
      );
      setVoidRequestOrder(null);
      setVoidReason("");
      await loadPendingTickets();
      await loadOrders();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const viewingRequest = Boolean(voidRequestTicket);
  const totalPages = Math.max(1, Math.ceil(totalItems / visibleCount));

  return (
    <section className="panel">
      <div className="section-heading">
        <h2>{todayOnly ? "Today's Orders" : "All Orders"} ({totalItems})</h2>
        {!todayOnly && (
          <div className="form-actions">
            <label className="field orders-limit">
              <span>Show</span>
              <select
                className="input"
                value={visibleCount}
                onChange={(e) => { setPage(0); setVisibleCount(Number(e.target.value)); }}
              >
                {[10, 25, 50, 100].map((count) => (
                  <option key={count} value={count}>{count}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0 || loading}>Prev</button>
            <span className="muted">Page {page + 1} / {totalPages}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1 || loading}>Next</button>
          </div>
        )}
      </div>
      {error && <div className="alert error">{error}</div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Order #</th>
              <th>Customer</th>
              <th>Order Created</th>
              <th>Order Completed</th>
              <th>Method</th>
              <th>Total</th>
              <th>Paid</th>
              <th>Change</th>
              <th>Status</th>
              <th className="center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="10" className="center muted">Loading orders...</td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan="10" className="center muted">
                  No orders recorded yet.
                </td>
              </tr>
            ) : (
              orders.map((order) => {
                const pendingTicket = pendingTickets[order.id];
                const canVoid = !["VOIDED", "EXPIRED", "COMPLETED"].includes(
                  order.status
                );
                return (
                  <tr key={order.id} className="order-row">
                      <td>{order.orderNumber}</td>
                      <td>
                        <strong>{order.customerName}</strong>
                      </td>
                      <td>{formatDateTime(order.createdAt)}</td>
                      <td>{formatDateTime(order.completedAt)}</td>
                      <td>{order.paymentMethod}</td>
                      <td>{formatMoney(order.totalAmount)}</td>
                      <td>
                        {order.amountPaid !== null &&
                        order.amountPaid !== undefined
                          ? formatMoney(order.amountPaid)
                          : "-"}
                      </td>
                      <td>
                        {order.changeAmount !== null &&
                        order.changeAmount !== undefined
                          ? formatMoney(order.changeAmount)
                          : "-"}
                      </td>
                      <td>
                        <span className={`badge ${badgeForStatus(order.status)}`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="actions-cell center-actions">
                        <div className="actions-cell-inner">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm items-toggle"
                            onClick={() => setDetailOrder(order)}
                          >
                            More Details
                          </button>
                          {order.receiptImageUrl && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setReceiptModalOrder(order)}
                            >
                              Receipt Photo
                            </button>
                          )}
                          {canVoid && (
                            pendingTicket ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => openViewRequest(pendingTicket)}
                              >
                                View Request
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => openVoidModal(order)}
                              >
                                Request Void
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>

                );
              })
            )}
          </tbody>
        </table>
      </div>

      {detailOrder && (
        <div
          className="modal-backdrop"
          onClick={() => setDetailOrder(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Order Details - {detailOrder.orderNumber}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDetailOrder(null)}
              >
                Close
              </button>
            </div>
            <div className="order-staff-detail">
              <div>
                <span className="muted">Customer:</span>{" "}
                <strong>{detailOrder.customerName}</strong>
              </div>
              <div>
                <span className="muted">Staff 1:</span>{" "}
                <strong>{detailOrder.staff1 || "-"}</strong>
              </div>
              <div>
                <span className="muted">Staff 2:</span>{" "}
                <strong>{detailOrder.staff2 || "-"}</strong>
              </div>
            </div>
            <div className="order-items-detail">
              {(detailOrder.items || []).map((item) => (
                <div key={item.id} className="summary-row">
                  <span>
                    {item.productName}
                    {item.size ? ` (${item.size})` : ""}
                    {item.options ? ` - ${item.options}` : ""} (
                    {formatMoney(item.unitPrice)} × {item.quantity})
                  </span>
                  <strong>{formatMoney(item.subtotal)}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {receiptModalOrder && (
        <div
          className="modal-backdrop"
          onClick={() => setReceiptModalOrder(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                Receipt - {receiptModalOrder.customerName} (
                {receiptModalOrder.orderNumber})
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setReceiptModalOrder(null)}
              >
                Close
              </button>
            </div>
            <img
              src={
                /^https?:\/\//i.test(receiptModalOrder.receiptImageUrl || "")
                  ? receiptModalOrder.receiptImageUrl
                  : `${BACKEND_BASE}${receiptModalOrder.receiptImageUrl}`
              }
              alt="Uploaded online payment receipt"
              className="receipt-modal-img"
            />
          </div>
        </div>
      )}

      {voidRequestOrder && (
        <div
          className="modal-backdrop"
          onClick={() => setVoidRequestOrder(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{viewingRequest ? "View Void Request" : "Request Void"}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setVoidRequestOrder(null)}
              >
                Close
              </button>
            </div>
            <form className="stack-form" onSubmit={handleVoidRequest}>
              <div className="order-void-summary">
                <div className="summary-row">
                  <span>Staff 1</span>
                  <strong>{voidRequestOrder.staff1 || "-"}</strong>
                </div>
                <div className="summary-row">
                  <span>Total</span>
                  <strong>{formatMoney(voidRequestOrder.totalAmount)}</strong>
                </div>
                <div className="summary-row">
                  <span>Amount Paid</span>
                  <strong>
                    {voidRequestOrder.amountPaid !== null &&
                    voidRequestOrder.amountPaid !== undefined
                      ? formatMoney(voidRequestOrder.amountPaid)
                      : "-"}
                  </strong>
                </div>
                <div className="summary-row">
                  <span>Change</span>
                  <strong>
                    {voidRequestOrder.changeAmount !== null &&
                    voidRequestOrder.changeAmount !== undefined
                      ? formatMoney(voidRequestOrder.changeAmount)
                      : "-"}
                  </strong>
                </div>
                <div className="order-void-items">
                  <strong>Items to be voided</strong>
                  {(voidRequestOrder.items || []).map((item) => (
                    <div key={item.id} className="summary-row">
                      <span>
                        {item.productName}
                        {item.size ? ` (${item.size})` : ""}
                        {item.options ? ` - ${item.options}` : ""} (
                        {formatMoney(item.unitPrice)} × {item.quantity})
                      </span>
                      <strong>{formatMoney(item.subtotal)}</strong>
                    </div>
                  ))}
                </div>
                <div className="summary-row">
                  <span>Order Number</span>
                  <strong>{voidRequestOrder.orderNumber}</strong>
                </div>
              </div>
              <div className="field">
                <span>Reason:</span>
                {!viewingRequest && (
                  <div className="chip-group">
                    {SUGGESTED_VOID_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        tabIndex={-1}
                        className="chip-btn"
                        onClick={() => setVoidReason(r)}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
                <textarea
                  className="input"
                  value={voidReason}
                  onChange={viewingRequest ? undefined : (e) => setVoidReason(e.target.value)}
                  placeholder="Explain why this order should be voided"
                  required={!viewingRequest}
                  readOnly={viewingRequest}
                  rows={4}
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setVoidRequestOrder(null)}
                >
                  Close
                </button>
                {viewingRequest ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleCancelVoidRequest}
                  >
                    Cancel Request
                  </button>
                ) : (
                  <button type="submit" className="btn btn-danger">
                    Submit Request
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

