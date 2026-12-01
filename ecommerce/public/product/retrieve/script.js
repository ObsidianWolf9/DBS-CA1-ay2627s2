// Products page
//   /product/retrieve         -> all products (grid)
//   /product/retrieve?id=N    -> single product with its reviews and
//                                nested comments (get_reviews + get_comments)

let allProducts = [];
const currentMemberId = parseInt(localStorage.getItem("memberId"), 10);

document.addEventListener("DOMContentLoaded", () => {
  if (!requireLogin()) return;

  const productId = new URLSearchParams(window.location.search).get("id");
  if (productId) {
    document.getElementById("listView").classList.add("hidden");
    document.getElementById("detailView").classList.remove("hidden");
    document.querySelector(".page-header h1").textContent = "Product Details";
    document.querySelector(".page-header p").textContent = "Reviews and discussion from our members";
    loadProductDetail(productId);
  } else {
    loadProducts();
  }
});

// =============================================================
// ALL PRODUCTS (grid)
// =============================================================
async function loadProducts() {
  try {
    const { ok, data } = await apiFetch("/api/product/retrieve/all");
    if (ok) {
      allProducts = data.products;
      renderProducts(allProducts);
    } else {
      showError(data.message);
    }
  } catch (err) {
    showError("Failed to load products. Please try again.");
  }
}

function renderProducts(products) {
  const grid = document.getElementById("productGrid");
  const countEl = document.getElementById("productCount");

  countEl.textContent = `Showing ${products.length} product${products.length !== 1 ? "s" : ""}`;

  if (products.length === 0) {
    grid.innerHTML = `
      <div class="no-results">
        <div class="no-results-icon">🔍</div>
        <h3>No products found</h3>
        <p>Try adjusting your search or filter.</p>
      </div>`;
    return;
  }

  grid.innerHTML = products.map((p) => {
    const stock = Number(p.stockQuantity);
    const stockClass = stock === 0 ? "out" : stock < 20 ? "low" : "";
    const stockLabel = stock === 0 ? "Out of Stock" : `${stock} in stock`;
    return `
      <div class="product-card">
        <div class="product-image-wrapper">
          <div class="product-image-placeholder">🍶</div>
          <span class="product-type-badge">${escapeHtml(p.productType || "Bottle")}</span>
        </div>
        <div class="product-body">
          <div class="product-name">${escapeHtml(p.name)}</div>
          <div class="product-description">${escapeHtml(p.description || "No description available.")}</div>
          <div class="product-country">🌏 Made in ${escapeHtml(p.country || "N/A")}</div>
          <div class="product-meta">
            <span class="product-price">S$${parseFloat(p.unitPrice).toFixed(2)}</span>
            <span class="product-stock ${stockClass}">${stockLabel}</span>
          </div>
          <div class="card-buttons">
            <a class="btn-view" href="/product/retrieve?id=${p.id}">💬 View Reviews</a>
            <button class="btn-review" onclick="goToReview(${p.id})">✍️ Write a Review</button>
          </div>
        </div>
      </div>`;
  }).join("");
}

function filterProducts() {
  const search = document.getElementById("searchInput").value.toLowerCase();
  const category = document.getElementById("categoryFilter").value;
  const sort = document.getElementById("sortFilter").value;

  let filtered = allProducts.filter((p) => {
    const matchSearch =
      p.name.toLowerCase().includes(search) ||
      (p.description && p.description.toLowerCase().includes(search));
    const matchCategory = !category || p.productType === category;
    return matchSearch && matchCategory;
  });

  if (sort === "price-asc") filtered.sort((a, b) => a.unitPrice - b.unitPrice);
  else if (sort === "price-desc") filtered.sort((a, b) => b.unitPrice - a.unitPrice);
  else if (sort === "name-asc") filtered.sort((a, b) => a.name.localeCompare(b.name));

  renderProducts(filtered);
}

function goToReview(productId) {
  const product = allProducts.find((p) => p.id === productId);
  localStorage.setItem("selectedProductId", productId);
  localStorage.setItem("selectedProductName", product ? product.name : "");
  window.location.href = "/review/create";
}

function showError(msg) {
  const el = document.getElementById("message");
  el.textContent = msg;
  el.className = "message error";
}

// =============================================================
// SINGLE PRODUCT + REVIEWS + NESTED COMMENTS
// =============================================================
async function loadProductDetail(productId) {
  try {
    // Product + its reviews (get_reviews) and all comments for the product (get_comments)
    const [productRes, commentRes] = await Promise.all([
      apiFetch(`/api/product/retrieve/${encodeURIComponent(productId)}`),
      apiFetch(`/api/comment/retrieve?productId=${encodeURIComponent(productId)}`),
    ]);

    if (!productRes.ok) {
      showError(productRes.data.message || "Product not found.");
      document.getElementById("detailView").classList.add("hidden");
      return;
    }
    renderProductRow(productRes.data.product);
    renderReviews(productRes.data.reviews, commentRes.ok ? commentRes.data.comments : []);
    if (!commentRes.ok) showError(commentRes.data.message || "Could not load comments.");
  } catch (err) {
    showError("Failed to load product. Please try again.");
  }
}

function renderProductRow(p) {
  document.getElementById("productRow").innerHTML = `
    <tr>
      <td><strong>${escapeHtml(p.name)}</strong></td>
      <td>${escapeHtml(p.description || "–")}</td>
      <td>S$${parseFloat(p.unitPrice).toFixed(2)}</td>
      <td>${escapeHtml(p.country || "–")}</td>
      <td>${escapeHtml(p.productType || "–")}</td>
      <td class="img-cell">🍶</td>
      <td>${formatDateTime(p.manufacturedOn)}</td>
    </tr>`;

  document.getElementById("writeReviewBtn").onclick = () => {
    localStorage.setItem("selectedProductId", p.id);
    localStorage.setItem("selectedProductName", p.name);
    window.location.href = "/review/create";
  };
}

function renderReviews(reviews, comments) {
  const container = document.getElementById("reviewsContainer");

  if (reviews.length === 0) {
    container.innerHTML = `
      <div class="review-block empty">
        <p>No reviews yet. Bought this product? Be the first to review it!</p>
      </div>`;
    return;
  }

  container.innerHTML = reviews.map((r) => {
    const isOwnReview = r.memberId === currentMemberId;
    const reviewComments = comments.filter((c) => c.reviewId === r.reviewId);
    const activeCount = reviewComments.filter((c) => !c.isDeleted).length;

    // Build the tree: parentCommentId -> [children]  (rows already arrive in thread order)
    const children = {};
    reviewComments.forEach((c) => {
      const key = c.parentCommentId ?? "root";
      (children[key] = children[key] || []).push(c);
    });

    return `
      <div class="review-block ${isOwnReview ? "own" : ""}" id="review-${r.reviewId}">
        <div class="review-line"><span class="label">Member Username:</span>
          <strong>${escapeHtml(r.memberUsername)}</strong>
          ${isOwnReview ? '<span class="you-badge">Your review</span>' : ""}</div>
        <div class="review-line"><span class="label">Rating:</span> ${renderStars(r.rating)}</div>
        <div class="review-line"><span class="label">Review Text:</span> <span class="review-body">${escapeHtml(r.reviewText)}</span></div>
        <div class="review-line"><span class="label">Last Updated:</span> ${formatDateTime(r.updatedAt)}</div>

        <div class="comments-box">
          <div class="comments-title">💬 Comments (${activeCount})</div>
          <div id="msg-${r.reviewId}" class="message hidden"></div>
          ${renderCommentTree(children, "root", r.reviewId)}
          ${isOwnReview
            ? `<p class="own-note">This is your review, so you can't add a top-level comment.
                 You can reply to other members' comments above.</p>`
            : `<div class="comment-form">
                 <textarea id="new-comment-${r.reviewId}" maxlength="500"
                   placeholder="Write a comment..."></textarea>
                 <button class="btn-small btn-blue" data-action="post" data-review-id="${r.reviewId}">Post Comment</button>
               </div>`}
        </div>
      </div>`;
  }).join("");
}

// Recursively renders a comment and its replies (nested <ul>)
function renderCommentTree(children, parentKey, reviewId) {
  const list = children[parentKey];
  if (!list || list.length === 0) {
    return parentKey === "root" ? '<p class="no-comments">No comments yet.</p>' : "";
  }
  return `<ul class="comment-list">${list.map((c) => {
    const isMine = c.memberId === currentMemberId;
    const body = c.isDeleted
      ? `<div class="comment-text deleted">[deleted]</div>`
      : `<div class="comment-meta">
           <strong>${escapeHtml(c.memberUsername)}</strong>${isMine ? ' <span class="you-badge">You</span>' : ""}
           · <span>${formatDateTime(c.createdAt)}</span>
         </div>
         <div class="comment-text">${escapeHtml(c.commentText)}</div>
         <div class="comment-actions">
           <button class="link-btn" data-action="toggle-reply" data-comment-id="${c.commentId}">Reply</button>
           ${isMine ? `<button class="link-btn danger" data-action="delete" data-comment-id="${c.commentId}" data-review-id="${reviewId}">Delete</button>` : ""}
         </div>
         <div class="comment-form reply hidden" id="reply-box-${c.commentId}">
           <textarea id="reply-text-${c.commentId}" maxlength="500"
             placeholder="Reply to ${escapeHtml(c.memberUsername)}..."></textarea>
           <button class="btn-small btn-blue" data-action="reply" data-review-id="${reviewId}" data-comment-id="${c.commentId}">Post Reply</button>
           <button class="btn-small btn-grey" data-action="toggle-reply" data-comment-id="${c.commentId}">Cancel</button>
         </div>`;
    return `
      <li class="comment" id="comment-${c.commentId}">
        ${body}
        ${renderCommentTree(children, c.commentId, reviewId)}
      </li>`;
  }).join("")}</ul>`;
}

// One click listener for every comment button (event delegation).
// Note: inline onclick="createComment(...)" would NOT work - inside inline
// handlers the browser looks names up on `document` first, and
// document.createComment is a built-in DOM method.
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const reviewId = parseInt(btn.dataset.reviewId, 10);
  const commentId = parseInt(btn.dataset.commentId, 10);
  switch (btn.dataset.action) {
    case "post":         createComment(reviewId); break;
    case "reply":        createComment(reviewId, commentId); break;
    case "delete":       deleteComment(commentId, reviewId); break;
    case "toggle-reply": toggleReplyBox(commentId); break;
  }
});

function toggleReplyBox(commentId) {
  const box = document.getElementById(`reply-box-${commentId}`);
  box.classList.toggle("hidden");
  if (!box.classList.contains("hidden")) document.getElementById(`reply-text-${commentId}`).focus();
}

// =============================================================
// Create a comment (top-level when parentCommentId is null, otherwise a reply)
// POST /api/comment/create -> create_comment stored procedure
// =============================================================
async function createComment(reviewId, parentCommentId = null) {
  const textEl = parentCommentId
    ? document.getElementById(`reply-text-${parentCommentId}`)
    : document.getElementById(`new-comment-${reviewId}`);
  const msgEl = document.getElementById(`msg-${reviewId}`);

  try {
    const { ok, data } = await apiFetch("/api/comment/create", {
      method: "POST",
      body: { reviewId, parentCommentId, commentText: textEl.value },
    });
    if (ok) {
      await reloadAndFlash(reviewId, data.message, "success");
    } else {
      showMessage(msgEl, data.message || "Could not post comment.", "error");
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  }
}

// =============================================================
// Delete a comment
// DELETE /api/comment/delete -> delete_comment stored procedure
// =============================================================
async function deleteComment(commentId, reviewId) {
  const msgEl = document.getElementById(`msg-${reviewId}`);
  try {
    const { ok, data } = await apiFetch("/api/comment/delete", {
      method: "DELETE",
      body: { commentId },
    });
    if (ok) {
      await reloadAndFlash(reviewId, data.message, "success");
    } else {
      showMessage(msgEl, data.message || "Could not delete comment.", "error");
    }
  } catch (err) {
    showMessage(msgEl, "Server error. Please try again.", "error");
  }
}

// Re-load the product's reviews and comments, then show a message on the same review
async function reloadAndFlash(reviewId, msg, type) {
  const productId = new URLSearchParams(window.location.search).get("id");
  await loadProductDetail(productId);
  const msgEl = document.getElementById(`msg-${reviewId}`);
  if (msgEl) {
    showMessage(msgEl, msg, type);
    setTimeout(() => hideMessage(msgEl), 4000);
  }
}
