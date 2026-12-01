// Update Review page
// Review Id is pre-filled from ?reviewId= (the Update button on My Reviews).
// The current review is shown as a preview; ownership and validation are
// checked by the update_review stored procedure.

let myReviews = [];

document.addEventListener("DOMContentLoaded", async () => {
  if (!requireLogin()) return;

  const reviewIdInput = document.getElementById("reviewId");
  reviewIdInput.value = new URLSearchParams(window.location.search).get("reviewId") || "";

  // Load the member's reviews once so we can preview the current values
  const { ok, data } = await apiFetch("/api/review/retrieve/all");
  if (ok) myReviews = data.reviews;
  showPreview();

  reviewIdInput.addEventListener("input", showPreview);
  document.getElementById("updateForm").addEventListener("submit", updateReview);
});

function showPreview() {
  const id = parseInt(document.getElementById("reviewId").value, 10);
  const preview = document.getElementById("preview");
  const r = myReviews.find((x) => x.reviewId === id);
  if (!r) {
    preview.className = "preview hidden";
    return;
  }
  preview.className = "preview";
  preview.innerHTML = `
    <div class="preview-title">Current review</div>
    <div class="review-row"><span class="label">Product Name:</span> ${escapeHtml(r.productName)}</div>
    <div class="review-row"><span class="label">Rating:</span> ${renderStars(r.rating)}</div>
    <div class="review-row"><span class="label">Review Text:</span>
      <span class="review-text-block">${escapeHtml(r.reviewText)}</span></div>
    <div class="review-row"><span class="label">Last Updated:</span> ${formatDateTime(r.updatedAt)}</div>`;
}

async function updateReview(e) {
  e.preventDefault();
  const msgEl = document.getElementById("message");
  const btn = document.getElementById("updateBtn");

  const body = {
    reviewId: document.getElementById("reviewId").value,
    rating: document.getElementById("rating").value,
    reviewText: document.getElementById("reviewText").value,
  };

  btn.disabled = true;
  btn.textContent = "Updating...";
  try {
    const { ok, data } = await apiFetch("/api/review/update", { method: "PUT", body });
    if (ok) {
      showMessage(msgEl, `${data.message} Redirecting to My Reviews...`, "success");
      setTimeout(() => (window.location.href = "/review/retrieve/all"), 1500);
    } else {
      showMessage(msgEl, data.message || "Could not update review.", "error");
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Update";
  }
}
