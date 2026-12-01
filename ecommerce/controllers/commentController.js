const commentModel = require("../models/commentModel");
const { handleDbError, blankToNull } = require("../utils/dbError");

// POST /api/comment/create   body: { reviewId, parentCommentId, commentText }
const createComment = async (req, res) => {
  const { reviewId, parentCommentId, commentText } = req.body;
  try {
    const row = await commentModel.createComment(
      req.user.id, blankToNull(reviewId), blankToNull(parentCommentId), blankToNull(commentText)
    );
    res.status(201).json({
      success: true,
      message: parentCommentId ? "Reply posted." : "Comment posted.",
      commentId: row.oCommentId,
    });
  } catch (err) {
    handleDbError(res, err);
  }
};

// GET /api/comment/retrieve?reviewId=1   or   ?productId=1
const getComments = async (req, res) => {
  try {
    const comments = await commentModel.getComments(
      blankToNull(req.query.reviewId), blankToNull(req.query.productId)
    );
    res.json({ success: true, comments });
  } catch (err) {
    handleDbError(res, err);
  }
};

// DELETE /api/comment/delete   body: { commentId }
const deleteComment = async (req, res) => {
  const { commentId } = req.body;
  try {
    const row = await commentModel.deleteComment(req.user.id, blankToNull(commentId));
    res.json({
      success: true,
      result: row.oResult,
      message:
        row.oResult === "SOFT_DELETED"
          ? "Comment deleted. Its replies are kept under a [deleted] placeholder."
          : "Comment deleted.",
    });
  } catch (err) {
    handleDbError(res, err);
  }
};

module.exports = { createComment, getComments, deleteComment };
