import { useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import Toast, { ToastContainer } from "./Toast";
import FilterSelect from "./FilterSelect";

const isAdminUser = (user) =>
  String(user?.role || "")
    .toUpperCase()
    .split(",")
    .map((part) => part.trim())
    .includes("ADMIN");

const isManagerUser = (user) =>
  String(user?.role || "")
    .toUpperCase()
    .split(",")
    .map((part) => part.trim())
    .includes("MANAGER");

function UserTableSection({
  title,
  emptyMessage,
  rows,
  loading,
  onEdit,
  onDelete,
  onToggleActive,
}) {
  return (
    <section className="panel" style={{ marginTop: "1.25rem" }}>
      <div className="section-heading">
        <h3>
          {title} ({rows.length})
        </h3>
      </div>
      <div className="table-wrap">
        <table className="data-table" style={{ minWidth: "520px" }}>
          <thead>
            <tr>
              <th style={{ width: "60px" }}>ID</th>
              <th>Name</th>
              <th style={{ width: "110px" }}>Role</th>
              <th style={{ width: "230px" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="4" className="center muted" style={{ padding: "2rem" }}>
                  Loading users...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan="4" className="center muted" style={{ padding: "2rem" }}>
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((user) => (
                <tr key={user.id} style={{ opacity: user.active === false ? 0.6 : 1 }}>
                  <td>#{user.id}</td>
                  <td>
                    <strong>{user.name}</strong>
                    {user.active === false && (
                      <span className="badge warning" style={{ marginLeft: "0.5rem", fontSize: "0.7rem" }}>
                        Deactivated
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${isManagerUser(user) ? "success" : ""}`}>
                      {user.role}
                    </span>
                  </td>
                  <td>
                    <div className="actions-cell">
                      <div className="actions-cell-inner">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onToggleActive(user)}
                        >
                          {user.active === false ? "Activate" : "Deactivate"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onEdit(user)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => onDelete(user)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function AdminDashboard({ onRefresh }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    role: "STAFF",
    pin: "",
  });

  const loadUsers = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await posApi.getStaffUsers();
      setUsers(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^\d{4,8}$/.test(formData.pin)) {
      setError("PIN must be 4 to 8 digits.");
      return;
    }
    setSaving(true);
    try {
      await posApi.createStaffUser(formData);
      setNotice(`Successfully created user "${formData.name}".`);
      setAdding(false);
      setFormData({ name: "", role: "STAFF", pin: "" });
      await loadUsers();
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    setError("");
    if (editingUser.pin && editingUser.pin.trim() !== "" && !/^\d{4,8}$/.test(editingUser.pin)) {
      setError("PIN must be 4 to 8 digits.");
      return;
    }
    setSaving(true);
    try {
      await posApi.updateStaffUser(editingUser.id, {
        name: editingUser.name,
        role: editingUser.role,
        pin: editingUser.pin,
      });
      setNotice(`Successfully updated user "${editingUser.name}".`);
      setEditingUser(null);
      await loadUsers();
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError("");
    setDeleting(true);
    try {
      await posApi.deleteStaffUser(deleteTarget.id);
      setNotice(`Deleted user "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadUsers();
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleActive = async (user) => {
    setError("");
    try {
      const updated = await posApi.toggleStaffUserActive(user.id, user.active === false ? true : false);
      setNotice(`User "${updated.name}" has been ${updated.active ? "activated" : "deactivated"}.`);
      await loadUsers();
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const visibleUsers = users.filter((user) => !isAdminUser(user));
  const managerUsers = visibleUsers.filter(isManagerUser);
  const staffUsers = visibleUsers.filter((user) => !isManagerUser(user));

  const openEditUser = (user) => {
    setError("");
    setEditingUser({
      id: user.id,
      name: user.name,
      role: user.role || "STAFF",
      pin: "",
    });
  };

  const openDeleteUser = (user) => {
    setError("");
    setDeleteTarget(user);
  };

  return (
    <div className="dashboard-wrap">
      {notice && (
        <ToastContainer>
          <Toast message={notice} success onClose={() => setNotice("")} />
        </ToastContainer>
      )}
      {error && !adding && !editingUser && !deleteTarget && (
        <ToastContainer>
          <Toast message={error} type="error" onClose={() => setError("")} />
        </ToastContainer>
      )}

      <div className="section-heading">
        <div>
          <h2>Admin Dashboard</h2>
          <span className="muted">
            Manage system users, credentials, and roles (Staff / Manager).
          </span>
        </div>
        <div className="summary-controls" style={{ width: "auto", display: "flex", gap: "0.75rem" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setError("");
              setAdding(true);
            }}
          >
            Add New User
          </button>
        </div>
      </div>

      <UserTableSection
        title="Managers"
        emptyMessage="No managers found in database."
        rows={managerUsers}
        loading={loading}
        onEdit={openEditUser}
        onDelete={openDeleteUser}
        onToggleActive={handleToggleActive}
      />

      <UserTableSection
        title="Staff"
        emptyMessage="No staff users found in database."
        rows={staffUsers}
        loading={loading}
        onEdit={openEditUser}
        onDelete={openDeleteUser}
        onToggleActive={handleToggleActive}
      />

      {adding && (
        <div className="modal-backdrop" onClick={() => setAdding(false)}>
          <div className="modal modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New User</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setAdding(false)}
              >
                Close
              </button>
            </div>
            {error && <div className="alert error">{error}</div>}
            <form className="stack-form" onSubmit={handleCreate}>
              <label className="field">
                <span>Name</span>
                <input
                  className="input"
                  placeholder="e.g. John Doe"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </label>
              <div className="field">
                <span>Role</span>
                <FilterSelect
                  value={formData.role}
                  ariaLabel="Role"
                  onChange={(value) => setFormData({ ...formData, role: value })}
                  options={[
                    { value: "STAFF", label: "Staff" },
                    { value: "MANAGER", label: "Manager" },
                  ]}
                />
              </div>
              <label className="field">
                <span>PIN (4–8 Digits)</span>
                <input
                  className="input pin-masked"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  data-lpignore="true"
                  maxLength={8}
                  placeholder="Enter 4–8 digit PIN"
                  value={formData.pin}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      pin: e.target.value.replace(/\D/g, "").slice(0, 8),
                    })
                  }
                  required
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setAdding(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : "Create User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingUser && (
        <div className="modal-backdrop" onClick={() => setEditingUser(null)}>
          <div className="modal modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit User — {editingUser.name}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setEditingUser(null)}
              >
                Close
              </button>
            </div>
            {error && <div className="alert error">{error}</div>}
            <form className="stack-form" onSubmit={handleUpdate}>
              <label className="field">
                <span>Name</span>
                <input
                  className="input"
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  required
                />
              </label>
              <div className="field">
                <span>Role</span>
                <FilterSelect
                  value={editingUser.role}
                  ariaLabel="Role"
                  onChange={(value) => setEditingUser({ ...editingUser, role: value })}
                  options={[
                    { value: "STAFF", label: "Staff" },
                    { value: "MANAGER", label: "Manager" },
                  ]}
                />
              </div>
              <label className="field">
                <span>New PIN (4–8 Digits, leave blank to keep unchanged)</span>
                <input
                  className="input pin-masked"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  data-lpignore="true"
                  maxLength={8}
                  placeholder="Leave blank to keep"
                  value={editingUser.pin}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      pin: e.target.value.replace(/\D/g, "").slice(0, 8),
                    })
                  }
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setEditingUser(null)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div className="modal modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Confirm Delete User</h3>
            </div>
            <p className="muted">
              Are you sure you want to delete user <strong>{deleteTarget.name}</strong>? This action cannot be undone.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Delete User"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
