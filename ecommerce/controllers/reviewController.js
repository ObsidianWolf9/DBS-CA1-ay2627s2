const reviewModel = require("../models/reviewModel");
const { handleDbError, blankToNull } = require("../utils/dbError");

// The logged-in member's ID always comes from the JWT (req.user.id),
// never from the request body, so nobody can act as another member.

// POST /api/review/create   body: { productId, rating, reviewText }
const createReview = async (req, res) => {
  const { productId, rating, reviewText } = req.body;
  try {
    const row = await reviewModel.createReview(
      req.user.id, blankToNull(productId), blankToNull(rating), blankToNull(reviewText)
    );
    res.status(201).json({ success: true, message: "Review created successfully.", reviewId: row.oReviewId });
  } catch (err) {
    handleDbError(res, err);
  }
};

// GET /api/review/retrieve/all
const getMyReviews = async (req, res) => {
  try {
    const reviews = await reviewModel.getReviewsByMember(req.user.id);
    res.json({ success: true, reviews });
  } catch (err) {
    handleDbError(res, err);
  }
};

// PUT /api/review/update   body: { reviewId, rating, reviewText }
const updateReview = async (req, res) => {
  const { reviewId, rating, reviewText } = req.body;
  try {
    const row = await reviewModel.updateReview(
      req.user.id, blankToNull(reviewId), blankToNull(rating), blankToNull(reviewText)
    );
    res.json({ success: true, message: "Review updated successfully.", updatedAt: row.oUpdatedAt });
  } catch (err) {
    handleDbError(res, err);
  }
};

// DELETE /api/review/delete   body: { reviewId }
const deleteReview = async (req, res) => {
  const { reviewId } = req.body;
  try {
    const row = await reviewModel.deleteReview(req.user.id, blankToNull(reviewId));
    const n = row.oDeletedComments;
    res.json({
      success: true,
      message: `Review deleted successfully${n > 0 ? `, along with ${n} comment${n === 1 ? "" : "s"}` : ""}.`,
      deletedComments: n,
    });
  } catch (err) {
    handleDbError(res, err);
  }
};

module.exports = { createReview, getMyReviews, updateReview, deleteReview };
