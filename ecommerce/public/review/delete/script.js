// Delete Review page
// Shows what will be deleted (including how many comments) and asks for
// confirmation. delete_review checks ownership and removes the comments too.

let myReviews = [];

document.addEventListener("DOMContentLoaded", async () => {
  if (!requireLogin()) return;

  const reviewIdInput = document.getElementById("reviewId");
  reviewIdInput.value = new URLSearchParams(window.location.search).get("reviewId") || "";

  const { ok, data } = await apiFetch("/api/review/retrieve/all");
  if (ok) myReviews = data.reviews;
  showPreview();

  reviewIdInput.addEventListener("input", () => {
    showPreview();
    document.getElementById("confirmBox").className = "confirm-box hidden";
  });
  document.getElementById("deleteForm").addEventListener("submit", askToConfirm);
  document.getElementById("confirmYes").addEventListener("click", deleteReview);
  document.getElementById("confirmNo").addEventListener("click", () => {
    document.getElementById("confirmBox").className = "confirm-box hidden";
  });
});

function findReview() {
  const id = parseInt(document.getElementById("reviewId").value, 10);
  return myReviews.find((x) => x.reviewId === id);
}

function showPreview() {
  const preview = document.getElementById("preview");
  const r = findReview();
  if (!r) {
    preview.className = "preview hidden";
    return;
  }
  preview.className = "preview";
  preview.innerHTML = `
    <div class="preview-title">Review to delete</div>
    <div class="review-row"><span class="label">Product Name:</span> ${escapeHtml(r.productName)}</div>
    <div class="review-row"><span class="label">Rating:</span> ${renderStars(r.rating)}</div>
    <div class="review-row"><span class="label">Review Text:</span>
      <span class="review-text-block">${escapeHtml(r.reviewText)}</span></div>
    <div class="review-row"><span class="label">Comments:</span> ${r.commentCount}</div>`;
}

function askToConfirm(e) {
  e.preventDefault();
  const id = document.getElementById("reviewId").value.trim();
  const r = findReview();
  const n = r ? Number(r.commentCount) : 0;
  document.getElementById("confirmText").textContent =
    `Delete review ${id || "(no ID)"}?` +
    (n > 0 ? ` Its ${n} comment${n === 1 ? "" : "s"} will also be deleted.` : "") +
    " This cannot be undone.";
  document.getElementById("confirmBox").className = "confirm-box";
}

async function deleteReview() {
  const msgEl = document.getElementById("message");
  const btn = document.getElementById("confirmYes");
  btn.disabled = true;
  try {
    const { ok, data } = await apiFetch("/api/review/delete", {
      method: "DELETE",
      body: { reviewId: document.getElementById("reviewId").value },
    });
    document.getElementById("confirmBox").className = "confirm-box hidden";
    if (ok) {
      showMessage(msgEl, `${data.message} Redirecting to My Reviews...`, "success");
      document.getElementById("preview").className = "preview hidden";
      setTimeout(() => (window.location.href = "/review/retrieve/all"), 1500);
    } else {
      showMessage(msgEl, data.message || "Could not delete review.", "error");
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  } finally {
    btn.disabled = false;
  }
}
