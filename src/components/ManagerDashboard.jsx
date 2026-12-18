import { useCallback, useEffect, useState } from "react";
import { posApi } from "../api/posApi";
import { SalesSummaryPanel } from "./CashierDashboard";
import CategoryManager from "./CategoryManager";
import ProductManager from "./ProductManager";
import StaffSchedule from "./StaffSchedule";
import StaffSummary from "./StaffSummary";
import AttendanceHistory from "./AttendanceHistory";
import AttendanceOverride from "./AttendanceOverride";
import MenuSchedulePanel from "./MenuSchedulePanel";
import OrderHistory from "./OrderHistory";
import VoidTickets from "./VoidTickets";

export default function ManagerDashboard({ products, categories, onRefresh }) {
  const [tab, setTab] = useState("summary");
  const [pendingVoidCount, setPendingVoidCount] = useState(0);

  const refreshPendingVoidCount = useCallback(async () => {
    try {
      const tickets = await posApi.getVoidTickets("PENDING");
      setPendingVoidCount((tickets || []).length);
    } catch {
      setPendingVoidCount(0);
    }
  }, []);

  useEffect(() => {
    refreshPendingVoidCount();
  }, [refreshPendingVoidCount]);

  return (
    <div className="manager-wrap">
      <div className="section-heading">
        <div>
          <h2>Manager Dashboard</h2>
          <span className="muted">
            Manage sales, staff, inventory, and approvals.
          </span>
        </div>
      </div>

      {pendingVoidCount > 0 && (
        <div className="alert error void-pending-banner" role="alert">
          <span>
            There {pendingVoidCount === 1 ? "is" : "are"} {pendingVoidCount}{" "}
            pending void {pendingVoidCount === 1 ? "ticket" : "tickets"} awaiting
            review.
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTab("void-tickets")}
          >
            Review Now
          </button>
        </div>
      )}

      <div className="subnav">
        <button
          type="button"
          className={`pill ${tab === "summary" ? "active" : ""}`}
          onClick={() => setTab("summary")}
        >
          Sales Summary
        </button>
        <button
          type="button"
          className={`pill ${tab === "staff-summary" ? "active" : ""}`}
          onClick={() => setTab("staff-summary")}
        >
          Staff Summary
        </button>
        <button
          type="button"
          className={`pill ${tab === "orders" ? "active" : ""}`}
          onClick={() => setTab("orders")}
        >
          All Orders
        </button>
        <button
          type="button"
          className={`pill ${tab === "attendance-history" ? "active" : ""}`}
          onClick={() => setTab("attendance-history")}
        >
          Time In / Out History
        </button>
        <button
          type="button"
          className={`pill ${tab === "schedule" ? "active" : ""}`}
          onClick={() => setTab("schedule")}
        >
          Manage Schedule
        </button>
        <button
          type="button"
          className={`pill ${tab === "menu-hours" ? "active" : ""}`}
          onClick={() => setTab("menu-hours")}
        >
          QR Menu Hours
        </button>
        <button
          type="button"
          className={`pill ${tab === "products" ? "active" : ""}`}
          onClick={() => setTab("products")}
        >
          Products ({products.length})
        </button>
        <button
          type="button"
          className={`pill ${tab === "categories" ? "active" : ""}`}
          onClick={() => setTab("categories")}
        >
          Categories ({categories.length})
        </button>
        <button
          type="button"
          className={`pill ${tab === "void-tickets" ? "active" : ""}`}
          onClick={() => setTab("void-tickets")}
        >
          Void Tickets ({pendingVoidCount})
        </button>
        <button
          type="button"
          className={`pill ${tab === "override" ? "active" : ""}`}
          onClick={() => setTab("override")}
        >
          Override
        </button>
      </div>

      {tab === "summary" && <SalesSummaryPanel />}
      {tab === "staff-summary" && <StaffSummary />}
      {tab === "orders" && <OrderHistory todayOnly={false} />}
      {tab === "attendance-history" && <AttendanceHistory />}
      {tab === "schedule" && <StaffSchedule canEdit />}
      {tab === "menu-hours" && <MenuSchedulePanel />}
      {tab === "products" && (
        <ProductManager
          products={products}
          categories={categories}
          onRefresh={onRefresh}
        />
      )}
      {tab === "categories" && (
        <CategoryManager categories={categories} onRefresh={onRefresh} />
      )}
      {tab === "void-tickets" && (
        <VoidTickets
          onRefresh={onRefresh}
          onTicketsChange={refreshPendingVoidCount}
        />
      )}
      {tab === "override" && <AttendanceOverride />}
    </div>
  );
}
