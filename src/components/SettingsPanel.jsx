import { useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import {
  CATEGORY_TYPE_LABELS,
  CATEGORY_TYPE_ORDER,
  GRID_ALIGN_OPTIONS,
  getCategoryTypeOrder,
  normalizeStaffPreferences,
} from "../utils/staffPreferences";
import Toast, { ToastContainer } from "./Toast";

export default function SettingsPanel({
  staffSession,
  preferences,
  onSavePreferences,
  onLogout,
}) {
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinLoading, setPinLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const [prefs, setPrefs] = useState(() =>
    normalizeStaffPreferences(preferences)
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [showCategoryOrder, setShowCategoryOrder] = useState(false);
  const [categoryOrderDraft, setCategoryOrderDraft] = useState([]);
  const [followManagerOrder, setFollowManagerOrder] = useState(false);

  useEffect(() => {
    setPrefs(normalizeStaffPreferences(preferences));
  }, [preferences]);

  const handlePinChange = async (e) => {
    e.preventDefault();
    if (!oldPin || !newPin || !confirmPin) {
      setToast({ type: "error", message: "All PIN fields are required." });
      return;
    }
    if (newPin !== confirmPin) {
      setToast({ type: "error", message: "New PIN and confirmation do not match." });
      return;
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setToast({ type: "error", message: "New PIN must be 4 to 8 digits." });
      return;
    }

    setPinLoading(true);
    try {
      await posApi.changePin(oldPin, newPin);
      setToast({ type: "success", message: "PIN successfully updated!" });
      setOldPin("");
      setNewPin("");
      setConfirmPin("");
    } catch (err) {
      setToast({ type: "error", message: err.message || "Failed to update PIN." });
    } finally {
      setPinLoading(false);
    }
  };

  const updatePref = (key, value) =>
    setPrefs((prev) => ({ ...prev, [key]: value }));

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await onSavePreferences(prefs);
      setToast({ type: "success", message: "Preferences saved successfully!" });
    } catch (err) {
      setToast({
        type: "error",
        message: err.message || "Failed to save preferences.",
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const openCategoryOrder = () => {
    const order = getCategoryTypeOrder(prefs.categoryOrder);
    setFollowManagerOrder(order == null);
    setCategoryOrderDraft(order || [...CATEGORY_TYPE_ORDER]);
    setShowCategoryOrder(true);
  };

  const closeCategoryOrder = () => setShowCategoryOrder(false);

  const moveCategoryType = (index, direction) => {
    setCategoryOrderDraft((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveCategoryOrder = () => {
    updatePref(
      "categoryOrder",
      followManagerOrder ? "manager" : categoryOrderDraft.join(",")
    );
    setShowCategoryOrder(false);
  };

  const categoryOrderSummary = (() => {
    const order = getCategoryTypeOrder(prefs.categoryOrder);
    if (!order) return "Manager category order";
    return order
      .map((type) => CATEGORY_TYPE_LABELS[type] || type)
      .join(" → ");
  })();

  return (
    <div className="barista-wrap" style={{ maxWidth: "800px", margin: "0 auto" }}>
      <ToastContainer>
        {toast && (
          <Toast
            type={toast.type}
            message={toast.message}
            onClose={() => setToast(null)}
          />
        )}
      </ToastContainer>
      <div className="section-heading">
        <h2>Settings</h2>
        <span className="muted">Manage your security PIN, preferences, and session info.</span>
      </div>

      {/* Change PIN Section */}
      <section className="panel" style={{ marginBottom: "1.5rem" }}>
        <h3>Change Security PIN</h3>
        <p className="muted" style={{ marginBottom: "1rem" }}>
          Update your 4 to 8 digit staff login PIN used for terminal and order authorization.
        </p>



        <form onSubmit={handlePinChange} className="stack-form" autoComplete="off">
          <div className="field">
            <span>Current PIN</span>
            <input
              type="text"
              className="input pin-masked"
              inputMode="numeric"
              maxLength={8}
              value={oldPin}
              onChange={(e) => setOldPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="Enter current PIN"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              name="pos-current-pin"
              required
            />
          </div>

          <div className="field">
            <span>New PIN (4–8 digits)</span>
            <input
              type="text"
              className="input pin-masked"
              inputMode="numeric"
              maxLength={8}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="Enter new PIN"
              autoComplete="new-password"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              name="pos-new-pin"
              required
            />
          </div>

          <div className="field">
            <span>Confirm New PIN</span>
            <input
              type="text"
              className="input pin-masked"
              inputMode="numeric"
              maxLength={8}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              placeholder="Confirm new PIN"
              autoComplete="new-password"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              name="pos-confirm-new-pin"
              required
            />
          </div>

          <div className="modal-actions" style={{ justifyContent: "flex-start", marginTop: "0.5rem" }}>
            <button type="submit" className="btn btn-primary" disabled={pinLoading}>
              {pinLoading ? "Updating PIN..." : "Update PIN"}
            </button>
          </div>
        </form>
      </section>

      {/* Staff Preferences Section */}
      <section className="panel" style={{ marginBottom: "1.5rem" }}>
        <h3>Staff Preferences</h3>
        <p className="muted" style={{ marginBottom: "1rem" }}>
          Saved to your staff account, so they follow you to any device.
        </p>

        <form onSubmit={handleSavePreferences} className="stack-form">
          <div className="field">
            <span>Appearance</span>
            <select
              className="input"
              value={prefs.theme}
              onChange={(e) => updatePref("theme", e.target.value)}
            >
              <option value="light">Light mode</option>
              <option value="dark">Dark mode</option>
            </select>
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              Choose the color theme for this terminal. Light is the default.
            </span>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.75rem", cursor: "pointer", marginBottom: "0.75rem" }}>
            <input
              type="checkbox"
              checked={prefs.soundEnabled}
              onChange={(e) => updatePref("soundEnabled", e.target.checked)}
              style={{ width: "1.2rem", height: "1.2rem", accentColor: "var(--caramel)" }}
            />
            <div>
              <strong>Enable Sound Alerts</strong>
              <div className="muted" style={{ fontSize: "0.85rem" }}>Play alert chime when new online orders or status updates arrive.</div>
            </div>
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "0.75rem", cursor: "pointer", marginBottom: "1rem" }}>
            <input
              type="checkbox"
              checked={prefs.compactView}
              onChange={(e) => updatePref("compactView", e.target.checked)}
              style={{ width: "1.2rem", height: "1.2rem", accentColor: "var(--caramel)" }}
            />
            <div>
              <strong>Compact Order View</strong>
              <div className="muted" style={{ fontSize: "0.85rem" }}>Show denser item cards in queues and order lists.</div>
            </div>
          </label>

          <h4 style={{ margin: "0.5rem 0 0.75rem" }}>Walk-in Order</h4>

          <label style={{ display: "flex", alignItems: "center", gap: "0.75rem", cursor: "pointer", marginBottom: "0.75rem" }}>
            <input
              type="checkbox"
              checked={prefs.quickCash}
              onChange={(e) => updatePref("quickCash", e.target.checked)}
              style={{ width: "1.2rem", height: "1.2rem", accentColor: "var(--caramel)" }}
            />
            <div>
              <strong>Show Quick Cash Buttons</strong>
              <div className="muted" style={{ fontSize: "0.85rem" }}>Show the Exact and bill shortcuts in the Walk-in cart.</div>
            </div>
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "0.75rem", cursor: "pointer", marginBottom: "0.75rem" }}>
            <input
              type="checkbox"
              checked={prefs.categoryDividers}
              onChange={(e) => updatePref("categoryDividers", e.target.checked)}
              style={{ width: "1.2rem", height: "1.2rem", accentColor: "var(--caramel)" }}
            />
            <div>
              <strong>Divide Categories into Rows</strong>
              <div className="muted" style={{ fontSize: "0.85rem" }}>Lay out Drinks, Pastries, and Add-ons as separate rows.</div>
            </div>
          </label>

          <div className="field">
            <span>Which Category Type Goes First</span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                flexWrap: "wrap",
              }}
            >
              <strong style={{ fontSize: "0.95rem" }}>{categoryOrderSummary}</strong>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={openCategoryOrder}
              >
                Change Order
              </button>
            </div>
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              Choose the order category types appear in the Walk-in grid.
            </span>
          </div>

          <div className="field">
            <span>Category &amp; Product Alignment</span>
            <select
              className="input"
              value={prefs.gridAlign}
              onChange={(e) => updatePref("gridAlign", e.target.value)}
            >
              {GRID_ALIGN_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="modal-actions" style={{ justifyContent: "flex-start" }}>
            <button type="submit" className="btn btn-secondary" disabled={savingPrefs}>
              {savingPrefs ? "Saving..." : "Save Preferences"}
            </button>
          </div>
        </form>
      </section>

      {/* Session & Security Info */}
      <section className="panel">
        <h3>Current Staff Session</h3>
        <div className="order-void-summary" style={{ marginTop: "0.75rem" }}>
          <div className="summary-row">
            <span>Staff Name</span>
            <strong>{staffSession?.name || "-"}</strong>
          </div>
          <div className="summary-row">
            <span>Role / Permissions</span>
            <strong>{staffSession?.role || "-"}</strong>
          </div>
          <div className="summary-row">
            <span>Session Status</span>
            <span className="badge success">ACTIVE</span>
          </div>
          <div className="summary-row">
            <span>App Version</span>
            <span className="muted">v1.0.9 (Build 10)</span>
          </div>
        </div>

        <div className="modal-actions" style={{ justifyContent: "flex-start", marginTop: "1rem" }}>
          <button type="button" className="btn btn-danger" onClick={onLogout}>
            Lock Terminal / Logout
          </button>
        </div>
      </section>

      {showCategoryOrder && (
        <div className="modal-backdrop">
          <div className="modal modal-compact">
            <div className="modal-header">
              <h3>Category Type Order</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeCategoryOrder}
              >
                Close
              </button>
            </div>
            <p className="muted">
              Use the arrows to control the order category types appear in the
              Walk-in grid.
            </p>

            <label
              className="category-order-row"
              style={{ cursor: "pointer" }}
            >
              <div className="category-order-name">
                <input
                  type="checkbox"
                  checked={followManagerOrder}
                  onChange={(e) => setFollowManagerOrder(e.target.checked)}
                  style={{
                    width: "1.1rem",
                    height: "1.1rem",
                    accentColor: "var(--caramel)",
                  }}
                />
                <div>
                  <strong>Follow manager category order</strong>
                  <div className="muted" style={{ fontSize: "0.8rem" }}>
                    Use the order set in Manager → Products → Category Order.
                  </div>
                </div>
              </div>
            </label>

            {followManagerOrder ? (
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                Category types will follow the manager's product ordering.
              </p>
            ) : (
              <div className="category-order-list">
                {categoryOrderDraft.map((type, index) => (
                  <div className="category-order-row" key={type}>
                    <div className="category-order-name">
                      <strong>{CATEGORY_TYPE_LABELS[type] || type}</strong>
                      <span className="badge">{type}</span>
                    </div>
                    <div className="category-order-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Move ${
                          CATEGORY_TYPE_LABELS[type] || type
                        } up`}
                        onClick={() => moveCategoryType(index, -1)}
                        disabled={index === 0}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Move ${
                          CATEGORY_TYPE_LABELS[type] || type
                        } down`}
                        onClick={() => moveCategoryType(index, 1)}
                        disabled={index === categoryOrderDraft.length - 1}
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={closeCategoryOrder}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={saveCategoryOrder}
              >
                Save Order
              </button>
            </div>
            <p className="muted" style={{ fontSize: "0.8rem", margin: 0 }}>
              Click Save Preferences to save this order to your account.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
