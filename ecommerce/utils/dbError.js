// Turns an error thrown by a stored procedure / function into an HTTP response.
// The validation itself happens in the database (RAISE EXCEPTION ... USING ERRCODE),
// so here we only map the SQLSTATE code to an HTTP status and pass the
// database's own message back to the page.
const STATUS_BY_SQLSTATE = {
  "22023": 400, // invalid_parameter_value  - bad input (RAISEd by our procedures)
  "22P02": 400, // invalid_text_representation - e.g. "abc" passed as an INT
  "22003": 400, // numeric_value_out_of_range
  "42501": 403, // insufficient_privilege   - not your review / comment
  "P0002": 404, // no_data_found            - review / comment / product not found
  "23505": 409, // unique_violation         - already reviewed this product
  "23503": 409, // foreign_key_violation
};

const handleDbError = (res, err) => {
  const status = STATUS_BY_SQLSTATE[err.code];
  if (status) {
    return res.status(status).json({ success: false, message: err.message });
  }
  console.error(err);
  return res.status(500).json({ success: false, message: "Server error." });
};

// Empty form fields ("") are sent to the database as NULL so the
// stored procedure can report "X is required" itself.
const blankToNull = (value) =>
  value === undefined || value === null || String(value).trim() === "" ? null : value;

module.exports = { handleDbError, blankToNull };
