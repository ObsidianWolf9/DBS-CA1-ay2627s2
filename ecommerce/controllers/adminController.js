const adminModel = require("../models/adminModel");
const { handleDbError, blankToNull } = require("../utils/dbError");

// GET /api/admin/dashboard/salesOrderSummary
//   ?startDate&endDate&productType&gender&status&ageGroup&groupBy&sortBy&sortDir
// Query values are passed straight to get_sale_order_summary, which
// validates them and does all of the summarising.
const getSaleOrderSummary = async (req, res) => {
  const q = req.query;
  try {
    const rows = await adminModel.getSaleOrderSummary({
      startDate: blankToNull(q.startDate),
      endDate: blankToNull(q.endDate),
      productType: blankToNull(q.productType),
      gender: blankToNull(q.gender),
      status: blankToNull(q.status),
      ageGroup: blankToNull(q.ageGroup),
      groupBy: blankToNull(q.groupBy),
      sortBy: blankToNull(q.sortBy),
      sortDir: blankToNull(q.sortDir),
    });
    res.json({ success: true, data: rows });
  } catch (err) {
    handleDbError(res, err);
  }
};

module.exports = { getSaleOrderSummary };
