const { query } = require("../config/database");

// Each model function only calls the stored procedure / function.
// All validation lives in the database (see sql/02_review_procedures.sql).

const createReview = async (memberId, productId, rating, reviewText) => {
  const result = await query("CALL create_review($1, $2, $3, $4, NULL)", [
    memberId, productId, rating, reviewText,
  ]);
  return result.rows[0]; // { oReviewId }
};

const updateReview = async (memberId, reviewId, rating, reviewText) => {
  const result = await query("CALL update_review($1, $2, $3, $4, NULL)", [
    memberId, reviewId, rating, reviewText,
  ]);
  return result.rows[0]; // { oUpdatedAt }
};

const deleteReview = async (memberId, reviewId) => {
  const result = await query("CALL delete_review($1, $2, NULL)", [memberId, reviewId]);
  return result.rows[0]; // { oDeletedComments }
};

const getReviewsByMember = async (memberId) => {
  const result = await query("SELECT * FROM get_reviews($1, NULL)", [memberId]);
  return result.rows;
};

const getReviewsByProduct = async (productId) => {
  const result = await query("SELECT * FROM get_reviews(NULL, $1)", [productId]);
  return result.rows;
};

module.exports = { createReview, updateReview, deleteReview, getReviewsByMember, getReviewsByProduct };
