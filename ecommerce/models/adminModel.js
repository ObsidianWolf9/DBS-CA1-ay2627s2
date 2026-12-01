const { query } = require("../config/database");

// All joining, filtering, grouping, aggregation and sorting is done by
// get_sale_order_summary (sql/04_sale_order_summary.sql).
const getSaleOrderSummary = async (f) => {
  const result = await query(
    "SELECT * FROM get_sale_order_summary($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    [f.startDate, f.endDate, f.productType, f.gender, f.status, f.ageGroup, f.groupBy, f.sortBy, f.sortDir]
  );
  return result.rows;
};

module.exports = { getSaleOrderSummary };
