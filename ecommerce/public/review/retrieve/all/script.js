// Retrieve All My Reviews page - data comes from get_reviews(memberId, NULL)

document.addEventListener("DOMContentLoaded", () => {
  if (!requireLogin()) return;
  loadMyReviews();
});

async function loadMyReviews() {
  const msgEl = document.getElementById("message");
  const listEl = document.getElementById("reviewList");
  const countEl = document.getElementById("reviewCount");

  try {
    const { ok, data } = await apiFetch("/api/review/retrieve/all");
    if (!ok) {
      showMessage(msgEl, data.message || "Could not load your reviews.", "error");
      countEl.textContent = "";
      return;
    }

    const reviews = data.reviews;
    countEl.textContent = `${reviews.length} review${reviews.length === 1 ? "" : "s"}`;

    if (reviews.length === 0) {
      listEl.innerHTML = `
        <div class="card empty-state">
          <div class="icon">📝</div>
          <p>You have not written any reviews yet.</p>
          <p style="margin-top:12px;"><a class="btn btn-primary" href="/product/retrieve">Browse products</a></p>
        </div>`;
      return;
    }

    listEl.innerHTML = reviews.map((r) => `
      <div class="card review-card">
        <div class="review-card-header">
          <span class="review-id">Review ID: ${r.reviewId}</span>
          <span class="badge">💬 ${r.commentCount} comment${Number(r.commentCount) === 1 ? "" : "s"}</span>
        </div>
        <div class="review-row"><span class="label">Product Name:</span>
          <a href="/product/retrieve?id=${r.productId}">${escapeHtml(r.productName)}</a></div>
        <div class="review-row"><span class="label">Rating:</span> ${renderStars(r.rating)}</div>
        <div class="review-row"><span class="label">Review Text:</span>
          <span class="review-text-block">${escapeHtml(r.reviewText)}</span></div>
        <div class="review-row"><span class="label">Last Updated:</span> ${formatDateTime(r.updatedAt)}</div>
        <div class="review-actions">
          <a class="btn btn-secondary btn-sm" href="/review/update?reviewId=${r.reviewId}">Update</a>
          <a class="btn btn-danger btn-sm" href="/review/delete?reviewId=${r.reviewId}">Delete</a>
        </div>
      </div>`).join("");
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  }
}
