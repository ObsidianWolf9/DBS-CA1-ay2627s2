// Shared helpers used by the review, product and comment pages.

// Redirects to login if there is no token. Returns the token otherwise.
function requireLogin() {
  const token = localStorage.getItem("token");
  if (!token) {
    window.location.href = "/auth/login";
    return null;
  }
  const navUser = document.getElementById("navUsername");
  if (navUser) navUser.textContent = localStorage.getItem("username") || "User";
  return token;
}

// fetch() wrapper: adds the JWT, sends/reads JSON, and always resolves to
// { ok, status, data } so pages can show the database's error message.
async function apiFetch(url, { method = "GET", body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${localStorage.getItem("token")}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (e) { data = { message: "Unexpected response from server." }; }

  // Token expired / invalid -> back to login
  if (res.status === 401 || (res.status === 403 && data.message === "Invalid or expired token.")) {
    localStorage.clear();
    window.location.href = "/auth/login";
  }
  return { ok: res.ok, status: res.status, data };
}

// Escape user-written text before putting it into innerHTML (prevents XSS).
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderStars(rating) {
  const n = parseInt(rating, 10) || 0;
  return `<span class="stars" title="${n} out of 5">${"★".repeat(n)}<span class="stars-empty">${"★".repeat(5 - n)}</span></span>`;
}

function formatDateTime(value) {
  if (!value) return "–";
  return new Date(value).toLocaleString("en-SG", {
    day: "numeric", month: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", second: "2-digit",
  });
}

function showMessage(el, msg, type) {
  el.textContent = msg;
  el.className = `message ${type}`;
}

function hideMessage(el) {
  el.className = "message hidden";
}

function logout() {
  localStorage.clear();
  window.location.href = "/auth/login";
}
