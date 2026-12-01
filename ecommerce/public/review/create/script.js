// Create Review page
// Product Id is pre-filled when coming from "Write a Review" on the Products page.
// All rules (completed order, one review per product, rating 1-5 ...) are
// checked by the create_review stored procedure; this page just shows its message.

document.addEventListener("DOMContentLoaded", () => {
  if (!requireLogin()) return;

  const params = new URLSearchParams(window.location.search);
  const productId = params.get("productId") || localStorage.getItem("selectedProductId");
  const productName = localStorage.getItem("selectedProductName");

  if (productId) {
    document.getElementById("productId").value = productId;
    if (productName && String(productId) === localStorage.getItem("selectedProductId")) {
      document.getElementById("formTitle").textContent = `Create Review for ${productName}`;
      document.getElementById("productHint").textContent = `Reviewing: ${productName}`;
    }
  }

  const text = document.getElementById("reviewText");
  text.addEventListener("input", () => {
    document.getElementById("charCount").textContent = text.value.length;
  });

  document.getElementById("createForm").addEventListener("submit", createReview);
});

async function createReview(e) {
  e.preventDefault();
  const msgEl = document.getElementById("message");
  const btn = document.getElementById("createBtn");

  const body = {
    productId: document.getElementById("productId").value,
    rating: document.getElementById("rating").value,
    reviewText: document.getElementById("reviewText").value,
  };

  btn.disabled = true;
  btn.textContent = "Creating...";
  try {
    const { ok, data } = await apiFetch("/api/review/create", { method: "POST", body });
    if (ok) {
      showMessage(msgEl, `${data.message} (Review ID ${data.reviewId}) Redirecting to My Reviews...`, "success");
      localStorage.removeItem("selectedProductId");
      localStorage.removeItem("selectedProductName");
      setTimeout(() => (window.location.href = "/review/retrieve/all"), 1500);
    } else {
      showMessage(msgEl, data.message || "Could not create review.", "error");
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Create";
  }
}
