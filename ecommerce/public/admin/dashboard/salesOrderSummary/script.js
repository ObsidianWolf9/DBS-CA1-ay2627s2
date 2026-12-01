// Admin dashboard - Sales Order Summary
// Every number on this page (rows AND stat cards) is calculated by the
// get_sale_order_summary database function. This script only collects the
// filters, calls the API and displays what comes back.

let currentRows = [];
let currentColumns = [];

document.addEventListener("DOMContentLoaded", () => {
  const token = localStorage.getItem("token");
  const role = localStorage.getItem("role");

  // Redirect non-admins away
  if (!token || parseInt(role) !== 1) {
    window.location.href = "/auth/login";
    return;
  }

  const username = localStorage.getItem("username") || "Admin";
  document.getElementById("navUsername").textContent = username;

  // Dates are left blank = all dates (the seeded orders are from 2025, so a
  // "last 6 months" default would show nothing). Load everything on open.
  loadSummary();
});

function formatDate(date) {
  return date.toISOString().split("T")[0];
}

// ---------- column layouts for each "Summarise By" option ----------
const money = (v) => (v === null || v === undefined ? "–" : `S$${parseFloat(v).toFixed(2)}`);
const num = (v) => (v === null || v === undefined ? "–" : Number(v).toLocaleString("en-SG"));
const date = (v) =>
  v ? new Date(v).toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" }) : "–";
const genderText = (g) => (g === "M" ? "Male" : g === "F" ? "Female" : "–");

const COL = {
  orderId:   { label: "Order ID",       value: (r) => `#${r.orderId}`, bold: true },
  orderDate: { label: "Order Date",     value: (r) => date(r.orderDatetime) },
  customer:  { label: "Customer Name",  value: (r) => r.customerName || "–" },
  gender:    { label: "Gender",         value: (r) => genderText(r.gender) },
  ageGroup:  { label: "Age Group",      value: (r) => r.ageGroup || "–" },
  product:   { label: "Product Name",   value: (r) => r.productName || "–" },
  category:  { label: "Category",       value: (r) => r.productType || "–", badge: true },
  qty:       { label: "Qty",            value: (r) => num(r.totalQuantity) },
  unitPrice: { label: "Unit Price",     value: (r) => money(r.unitPrice) },
  amount:    { label: "Total Amount",   value: (r) => money(r.totalAmount), bold: true },
  status:    { label: "Status",         value: (r) => r.status || "–", status: true },
  group:     { label: "Group",          value: (r) => r.groupLabel, bold: true },
  orders:    { label: "Orders",         value: (r) => num(r.orderCount) },
  customers: { label: "Customers",      value: (r) => num(r.customerCount) },
  avgOrder:  { label: "Avg Order Value (Completed)", value: (r) => money(r.avgOrderValue) },
  latest:    { label: "Latest Order",   value: (r) => date(r.latestOrderDatetime) },
};

const LAYOUTS = {
  line:         ["orderId", "orderDate", "customer", "gender", "product", "category", "qty", "unitPrice", "amount", "status"],
  order:        ["orderId", "orderDate", "customer", "gender", "product", "qty", "amount", "status"],
  product:      [["group", "Product Name"], "category", "unitPrice", "orders", "customers", "qty", "amount", "latest"],
  product_type: [["group", "Category"], "orders", "customers", "qty", "amount", "avgOrder", "latest"],
  member:       [["group", "Customer Name"], "gender", "ageGroup", "orders", "qty", "amount", "avgOrder", "latest"],
  gender:       [["group", "Gender"], "orders", "customers", "qty", "amount", "avgOrder", "latest"],
  age_group:    [["group", "Age Group"], "orders", "customers", "qty", "amount", "avgOrder", "latest"],
  month:        [["group", "Month"], "orders", "customers", "qty", "amount", "avgOrder", "latest"],
};

function columnsFor(groupBy) {
  return (LAYOUTS[groupBy] || LAYOUTS.line).map((c) => {
    const [key, label] = Array.isArray(c) ? c : [c, null];
    return { ...COL[key], label: label || COL[key].label };
  });
}

// =============================================================
// Load the summary: read filters -> GET API -> table + stat cards
// =============================================================
async function loadSummary() {
  const token = localStorage.getItem("token");
  const msgEl = document.getElementById("message");
  const groupBy = document.getElementById("groupBy").value;

  const filters = {
    startDate: document.getElementById("startDate").value,
    endDate: document.getElementById("endDate").value,
    productType: document.getElementById("productCategory").value,
    gender: document.getElementById("genderFilter").value,
    status: document.getElementById("statusFilter").value,
    ageGroup: document.getElementById("ageGroup").value,
    groupBy,
    sortBy: document.getElementById("sortBy").value,
    sortDir: document.getElementById("sortDir").value,
  };

  msgEl.className = "message hidden";
  showLoadingRows();

  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => { if (v) params.append(k, v); });

  try {
    const res = await fetch(`/api/admin/dashboard/salesOrderSummary?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();

    if (data.success) {
      currentRows = data.data;
      currentColumns = columnsFor(groupBy);
      renderTable(currentRows);
      updateStatCards(currentRows);
    } else {
      // Validation messages come straight from the database function
      showMessage(msgEl, data.message || "Failed to load data.", "error");
      clearTable();
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
    clearTable();
  }
}

// =============================================================
// Render the table for the current "Summarise By" layout
// =============================================================
function renderTable(rows) {
  const thead = document.getElementById("summaryTableHead");
  const tbody = document.getElementById("summaryTableBody");
  const countEl = document.getElementById("resultCount");
  const cols = currentColumns;

  thead.innerHTML = `<tr>${cols.map((c) => `<th>${c.label}</th>`).join("")}</tr>`;
  countEl.textContent = `${rows.length} record${rows.length !== 1 ? "s" : ""} found`;

  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${cols.length}" class="table-placeholder">
          <div class="placeholder-content">
            <div class="placeholder-icon">🔍</div>
            <p>No records match your filter criteria.</p>
          </div>
        </td>
      </tr>`;
    return;
  }

  const statusClass = { COMPLETED: "status-completed", PACKING: "status-packing", CANCELLED: "status-cancelled" };

  tbody.innerHTML = rows.map((row) => `
    <tr>${cols.map((c) => {
      const v = escapeHtml(c.value(row));
      if (c.status) return `<td><span class="status-badge ${statusClass[row.status] || ""}">${v}</span></td>`;
      if (c.badge)  return `<td><span class="status-badge" style="background:#e8f4fd;color:#1b6ca8;">${v}</span></td>`;
      return c.bold ? `<td><strong>${v}</strong></td>` : `<td>${v}</td>`;
    }).join("")}</tr>`).join("");
}

// =============================================================
// Stat cards - the grand totals are calculated by the database
// function and repeated on every row, so we just read row 0.
// =============================================================
function updateStatCards(rows) {
  const t = rows[0];
  document.getElementById("statTotalOrders").textContent = t ? num(t.grandOrderCount) : "0";
  document.getElementById("statTotalRevenue").textContent = t ? money(t.grandRevenue) : "S$0.00";
  document.getElementById("statTotalCustomers").textContent = t ? num(t.grandCustomerCount) : "0";
  document.getElementById("statAvgOrder").textContent = t && t.grandAvgOrderValue ? money(t.grandAvgOrderValue) : "S$0.00";
}

function showLoadingRows() {
  const tbody = document.getElementById("summaryTableBody");
  document.getElementById("resultCount").textContent = "Loading...";
  tbody.innerHTML = Array(6).fill(0).map(() => `
    <tr class="loading-row">
      ${Array(8).fill(0).map(() => `<td><div class="loading-cell" style="width:${60 + Math.random() * 40}%"></div></td>`).join("")}
    </tr>`).join("");
}

function clearTable() {
  currentRows = [];
  const tbody = document.getElementById("summaryTableBody");
  const countEl = document.getElementById("resultCount");
  countEl.textContent = "No data loaded";
  tbody.innerHTML = `
    <tr>
      <td colspan="10" class="table-placeholder">
        <div class="placeholder-content">
          <div class="placeholder-icon">📊</div>
          <p>Use the filters above and click <strong>Search</strong> to load data.</p>
        </div>
      </td>
    </tr>`;

  ["statTotalOrders", "statTotalRevenue", "statTotalCustomers", "statAvgOrder"]
    .forEach((id) => { document.getElementById(id).textContent = "–"; });
}

function resetFilters() {
  document.getElementById("startDate").value = "";
  document.getElementById("endDate").value = "";
  document.getElementById("productCategory").value = "";
  document.getElementById("groupBy").value = "line";
  document.getElementById("sortBy").value = "order_date";
  document.getElementById("sortDir").value = "DESC";
  document.getElementById("genderFilter").value = "";
  document.getElementById("statusFilter").value = "";
  document.getElementById("ageGroup").value = "";
  document.getElementById("message").className = "message hidden";
  loadSummary();
}

// =============================================================
// Export the rows currently shown as a CSV file
// =============================================================
function exportCSV() {
  const msgEl = document.getElementById("message");
  if (currentRows.length === 0) {
    showMessage(msgEl, "No data to export. Please search first.", "error");
    return;
  }
  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    currentColumns.map((c) => csvCell(c.label.toUpperCase())).join(","),
    ...currentRows.map((r) => currentColumns.map((c) => csvCell(c.value(r))).join(",")),
  ];
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `sales_order_summary_${document.getElementById("groupBy").value}_${formatDate(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function showMessage(el, msg, type) {
  el.textContent = msg;
  el.className = `message ${type}`;
}

function logout() {
  localStorage.clear();
  window.location.href = "/auth/login";
}
