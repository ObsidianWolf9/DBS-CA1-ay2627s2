const { query } = require("../config/database");

// All validation and access control is in sql/03_comment_procedures.sql

const createComment = async (memberId, reviewId, parentCommentId, commentText) => {
  const result = await query("CALL create_comment($1, $2, $3, $4, NULL)", [
    memberId, reviewId, parentCommentId, commentText,
  ]);
  return result.rows[0]; // { oCommentId }
};

const getComments = async (reviewId, productId) => {
  const result = await query("SELECT * FROM get_comments($1, $2)", [reviewId, productId]);
  return result.rows;
};

const deleteComment = async (memberId, commentId) => {
  const result = await query("CALL delete_comment($1, $2, NULL)", [memberId, commentId]);
  return result.rows[0]; // { oResult: 'DELETED' | 'SOFT_DELETED' }
};

module.exports = { createComment, getComments, deleteComment };
