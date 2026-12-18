import { useCallback, useEffect, useState } from "react";
import { posApi } from "../api/posApi";

const formatMoney = (value) => `₱${Number(value || 0).toFixed(2)}`;

const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString() : "—";

const badgeForStatus = (status) => {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED") return "danger";
  return "warning";
};

export default function VoidTickets({ onRefresh, onTicketsChange }) {
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await posApi.getVoidTickets(statusFilter);
      setTickets(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const handleDecision = async (decision) => {
    if (!selectedTicket) return;
    setBusy(true);
    setError("");
    try {
      if (decision === "APPROVE") {
        await posApi.approveVoidTicket(selectedTicket.id, "Manager");
      } else {
        await posApi.rejectVoidTicket(selectedTicket.id, "Manager");
      }
      setSelectedTicket(null);
      await loadTickets();
      if (onTicketsChange) await onTicketsChange();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const order = selectedTicket?.order;

  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Void Tickets ({tickets.length})</h2>
        <label className="field">
          <span>Status</span>
          <select
            className="input"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Tickets</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
      </div>
      {error && <div className="alert error">{error}</div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Order #</th>
              <th>Total Amount</th>
              <th>Requested By</th>
              <th>Requested At</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && tickets.length === 0 ? (
              [1, 2, 3].map((i) => (
                <tr key={i}>
                  <td><div className="skeleton-block" style={{ width: "50px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "60px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "80px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "90px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "120px", height: "20px" }} /></td>
                  <td><div className="skeleton-block" style={{ width: "70px", height: "20px" }} /></td>
                </tr>
              ))
            ) : tickets.length === 0 ? (
              <tr>
                <td colSpan="6" className="center muted">
                  No void tickets found.
                </td>
              </tr>
            ) : (
              tickets.map((ticket) => (
                <tr
                  key={ticket.id}
                  className="order-row clickable-row"
                  onClick={() => {
                    setSelectedTicket(ticket);
                    setError("");
                  }}
                >
                  <td>#{ticket.id}</td>
                  <td>{ticket.orderNumber}</td>
                  <td>{formatMoney(ticket.order?.totalAmount)}</td>
                  <td>{ticket.requestedBy || ticket.order?.staff1 || "—"}</td>
                  <td>{formatDateTime(ticket.requestedAt)}</td>
                  <td>
                    <span className={`badge ${badgeForStatus(ticket.status)}`}>
                      {ticket.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedTicket && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedTicket(null)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Void Ticket #{selectedTicket.id}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedTicket(null)}
              >
                Close
              </button>
            </div>
            <div className="stack-form">
              <div className="order-void-summary">
                <div className="summary-row">
                  <span>Staff 1</span>
                  <strong>{order?.staff1 || "—"}</strong>
                </div>
                <div className="summary-row">
                  <span>Total Amount</span>
                  <strong>{formatMoney(order?.totalAmount)}</strong>
                </div>
                <div className="summary-row">
                  <span>Amount Paid</span>
                  <strong>{formatMoney(order?.amountPaid)}</strong>
                </div>
                <div className="summary-row">
                  <span>Change</span>
                  <strong>{formatMoney(order?.changeAmount)}</strong>
                </div>
                <div className="summary-row">
                  <span>Requested At</span>
                  <strong>{formatDateTime(selectedTicket.requestedAt)}</strong>
                </div>
                <div className="summary-row">
                  <span>Order Number</span>
                  <strong>{selectedTicket.orderNumber}</strong>
                </div>
              </div>

              <div className="order-void-items">
                <strong>Items to be voided</strong>
                {(order?.items || []).map((item) => (
                  <div key={item.id} className="summary-row">
                    <span>
                      {item.productName}
                      {item.size ? ` (${item.size})` : ""}
                      {item.options ? ` — ${item.options}` : ""} (
                      {formatMoney(item.unitPrice)} × {item.quantity})
                    </span>
                    <strong>{formatMoney(item.subtotal)}</strong>
                  </div>
                ))}
              </div>

              <label className="field">
                <span>Reason:</span>
                <div className="input void-reason-box">
                  {selectedTicket.reason}
                </div>
              </label>

              {(selectedTicket.status === "APPROVED" ||
                selectedTicket.status === "REJECTED") && (
                <div className="order-void-summary">
                  <div className="summary-row">
                    <span>
                      {selectedTicket.status === "APPROVED"
                        ? "Accepted By"
                        : "Rejected By"}
                    </span>
                    <strong>{selectedTicket.reviewedBy || "Manager"}</strong>
                  </div>
                  <div className="summary-row">
                    <span>
                      {selectedTicket.status === "APPROVED"
                        ? "Time Accepted"
                        : "Time Rejected"}
                    </span>
                    <strong>{formatDateTime(selectedTicket.reviewedAt)}</strong>
                  </div>
                </div>
              )}

              {selectedTicket.status === "PENDING" && (
                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => handleDecision("REJECT")}
                    disabled={busy}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => handleDecision("APPROVE")}
                    disabled={busy}
                  >
                    {busy ? "Processing..." : "Approve & Void"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
