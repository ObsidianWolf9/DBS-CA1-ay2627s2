-- =====================================================================
-- ST0525 DBS CA1 - ADMIN DASHBOARD: get_sale_order_summary
-- Run AFTER 01_create_review_comment_tables.sql
--
-- One function does all the work (joins, filtering, grouping,
-- aggregation, sorting AND the stat-card totals), so the back-end only
-- passes parameters through and the front-end only displays the rows.
--
-- Parameters (all optional - pass NULL to skip a filter)
--   p_start_date / p_end_date  order date range (end date is inclusive)
--   p_product_type             e.g. 'Classic Bottle'
--   p_gender                   'M' or 'F'
--   p_status                   'COMPLETED' | 'PACKING' | 'CANCELLED'
--   p_age_group                'Under 25' | '25-34' | '35-44' | '45 and above'
--   p_group_by                 how rows are summarised:
--        'line'          one row per order line (default, like the brief)
--        'order'         one row per sale order
--        'product'       sales per product          (top-selling products)
--        'product_type'  sales per product category
--        'member'        spending per customer      (avg order value per member)
--        'gender'        spending per gender
--        'age_group'     spending per age group
--        'month'         sales per month
--   p_sort_by                  'order_date' | 'total_amount' | 'order_count' |
--                              'quantity' | 'customer_name' | 'status' | 'group'
--   p_sort_dir                 'ASC' | 'DESC' (default DESC)
--
-- Money rules (assumptions)
--   * Line amount = quantity x product.unit_price (the schema stores no
--     price-at-time-of-sale, so the current product price is used).
--   * Row amounts include every order that matches the filters.
--   * "Revenue" (grand_revenue, avg order value) counts COMPLETED orders
--     only - packing orders are not yet fulfilled and cancelled orders
--     earn nothing.
--   * Age group uses the member's age today.
--
-- pgAdmin tests:
--   SELECT * FROM get_sale_order_summary(NULL,NULL,NULL,NULL,NULL,NULL,'line','order_date','DESC');
--   SELECT * FROM get_sale_order_summary('2025-01-01','2025-03-31',NULL,'F','COMPLETED',NULL,'product','total_amount','DESC');
--   SELECT * FROM get_sale_order_summary(NULL,NULL,NULL,NULL,NULL,NULL,'age_group','total_amount','DESC');
-- =====================================================================

DROP FUNCTION IF EXISTS get_sale_order_summary(DATE, DATE, VARCHAR, CHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR);
CREATE OR REPLACE FUNCTION get_sale_order_summary(
    p_start_date    DATE,
    p_end_date      DATE,
    p_product_type  VARCHAR,
    p_gender        CHAR,
    p_status        VARCHAR,
    p_age_group     VARCHAR,
    p_group_by      VARCHAR,
    p_sort_by       VARCHAR,
    p_sort_dir      VARCHAR
)
RETURNS TABLE (
    group_label            TEXT,        -- what this row represents
    order_id               INT,         -- detail columns: filled in when they
    order_datetime         TIMESTAMP,   -- have ONE value for the row's group,
    customer_name          TEXT,     -- otherwise NULL
    gender                 TEXT,
    age_group              TEXT,
    product_name           TEXT,
    product_type           TEXT,
    status                 TEXT,
    unit_price             NUMERIC,
    order_count            BIGINT,      -- aggregates for the row's group
    customer_count         BIGINT,
    total_quantity         NUMERIC,
    total_amount           NUMERIC,
    avg_order_value        NUMERIC,
    latest_order_datetime  TIMESTAMP,
    grand_order_count      BIGINT,      -- totals across ALL filtered rows
    grand_customer_count   BIGINT,      -- (same value on every row, used
    grand_quantity         NUMERIC,     --  for the dashboard stat cards)
    grand_revenue          NUMERIC,
    grand_avg_order_value  NUMERIC
)
AS $$
DECLARE
    v_group     VARCHAR := lower(COALESCE(NULLIF(btrim(p_group_by), ''), 'line'));
    v_sort      VARCHAR := lower(COALESCE(NULLIF(btrim(p_sort_by),  ''), 'order_date'));
    v_dir       VARCHAR := upper(COALESCE(NULLIF(btrim(p_sort_dir), ''), 'DESC'));
    v_gender    CHAR    := upper(NULLIF(btrim(p_gender), ''));
    v_status    VARCHAR := upper(NULLIF(btrim(p_status), ''));
    v_type      VARCHAR := NULLIF(btrim(p_product_type), '');
    v_age_group VARCHAR := NULLIF(btrim(p_age_group), '');
BEGIN
    -- -------------------- Validate parameters --------------------
    IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
        RAISE EXCEPTION 'Start date (%) cannot be after end date (%).', p_start_date, p_end_date
            USING ERRCODE = '22023';
    END IF;
    IF v_gender IS NOT NULL AND v_gender NOT IN ('M', 'F') THEN
        RAISE EXCEPTION 'Gender must be M or F (got %).', p_gender USING ERRCODE = '22023';
    END IF;
    IF v_status IS NOT NULL AND v_status NOT IN ('COMPLETED', 'PACKING', 'CANCELLED') THEN
        RAISE EXCEPTION 'Status must be COMPLETED, PACKING or CANCELLED (got %).', p_status USING ERRCODE = '22023';
    END IF;
    IF v_age_group IS NOT NULL AND v_age_group NOT IN ('Under 25', '25-34', '35-44', '45 and above') THEN
        RAISE EXCEPTION 'Age group must be one of: Under 25, 25-34, 35-44, 45 and above (got %).', p_age_group
            USING ERRCODE = '22023';
    END IF;
    IF v_type IS NOT NULL THEN
        PERFORM 1 FROM product p WHERE p.product_type = v_type;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product category "%" does not exist.', v_type USING ERRCODE = '22023';
        END IF;
    END IF;
    IF v_group NOT IN ('line', 'order', 'product', 'product_type', 'member', 'gender', 'age_group', 'month') THEN
        RAISE EXCEPTION 'Invalid group by "%". Use line, order, product, product_type, member, gender, age_group or month.',
            p_group_by USING ERRCODE = '22023';
    END IF;
    IF v_sort NOT IN ('order_date', 'total_amount', 'order_count', 'quantity', 'customer_name', 'status', 'group') THEN
        RAISE EXCEPTION 'Invalid sort by "%". Use order_date, total_amount, order_count, quantity, customer_name, status or group.',
            p_sort_by USING ERRCODE = '22023';
    END IF;
    IF v_dir NOT IN ('ASC', 'DESC') THEN
        RAISE EXCEPTION 'Sort direction must be ASC or DESC (got %).', p_sort_dir USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    WITH lines AS (
        -- 1. JOIN the four tables and apply every FILTER
        SELECT so.id                               AS l_order_id,
               so.order_datetime                   AS l_order_datetime,
               so.status                           AS l_status,
               m.id                                AS l_member_id,
               m.username                          AS l_customer,
               m.gender                            AS l_gender,
               CASE
                   WHEN date_part('year', age(CURRENT_DATE, m.dob)) < 25 THEN 'Under 25'
                   WHEN date_part('year', age(CURRENT_DATE, m.dob)) < 35 THEN '25-34'
                   WHEN date_part('year', age(CURRENT_DATE, m.dob)) < 45 THEN '35-44'
                   ELSE '45 and above'
               END                                 AS l_age_group,
               p.id                                AS l_product_id,
               p.name                              AS l_product,
               p.product_type                      AS l_type,
               p.unit_price                        AS l_unit_price,
               soi.id                              AS l_item_id,
               soi.quantity                        AS l_qty,
               soi.quantity * p.unit_price         AS l_amount
        FROM sale_order so
        JOIN member          m   ON m.id = so.member_id
        JOIN sale_order_item soi ON soi.sale_order_id = so.id
        JOIN product         p   ON p.id = soi.product_id
        WHERE (p_start_date IS NULL OR so.order_datetime >= p_start_date)
          AND (p_end_date   IS NULL OR so.order_datetime <  p_end_date + 1)   -- inclusive end date
          AND (v_type       IS NULL OR p.product_type = v_type)
          AND (v_gender     IS NULL OR m.gender = v_gender)
          AND (v_status     IS NULL OR so.status = v_status)
    ),
    filtered AS (
        -- age group is calculated above, so it is filtered here
        SELECT l.*,
               CASE v_group
                   WHEN 'line'         THEN l.l_item_id::TEXT
                   WHEN 'order'        THEN l.l_order_id::TEXT
                   WHEN 'product'      THEN l.l_product_id::TEXT
                   WHEN 'product_type' THEN l.l_type
                   WHEN 'member'       THEN l.l_member_id::TEXT
                   WHEN 'gender'       THEN l.l_gender
                   WHEN 'age_group'    THEN l.l_age_group
                   WHEN 'month'        THEN to_char(l.l_order_datetime, 'YYYY-MM')
               END AS grp
        FROM lines l
        WHERE v_age_group IS NULL OR l.l_age_group = v_age_group
    ),
    totals AS (
        -- 2. Grand totals for the stat cards
        SELECT COUNT(DISTINCT f.l_order_id)                                            AS t_orders,
               COUNT(DISTINCT f.l_member_id)                                           AS t_customers,
               COALESCE(SUM(f.l_qty), 0)                                               AS t_qty,
               COALESCE(SUM(f.l_amount) FILTER (WHERE f.l_status = 'COMPLETED'), 0)    AS t_revenue,
               COUNT(DISTINCT f.l_order_id) FILTER (WHERE f.l_status = 'COMPLETED')    AS t_completed_orders
        FROM filtered f
    ),
    grouped AS (
        -- 3. GROUP and AGGREGATE by the chosen dimension
        SELECT f.grp,
               CASE v_group
                   WHEN 'line'         THEN 'Order #' || MIN(f.l_order_id) || ' - ' || MIN(f.l_product)
                   WHEN 'order'        THEN 'Order #' || MIN(f.l_order_id)
                   WHEN 'product'      THEN MIN(f.l_product)
                   WHEN 'product_type' THEN MIN(f.l_type)
                   WHEN 'member'       THEN MIN(f.l_customer)
                   WHEN 'gender'       THEN CASE MIN(f.l_gender) WHEN 'M' THEN 'Male' ELSE 'Female' END
                   WHEN 'age_group'    THEN MIN(f.l_age_group)
                   WHEN 'month'        THEN to_char(MIN(f.l_order_datetime), 'Mon YYYY')
               END                                                          AS g_label,
               CASE WHEN v_group IN ('line', 'order')            THEN MIN(f.l_order_id)        END AS g_order_id,
               CASE WHEN v_group IN ('line', 'order')            THEN MIN(f.l_order_datetime)  END AS g_order_datetime,
               CASE WHEN v_group IN ('line', 'order', 'member')  THEN MIN(f.l_customer)        END AS g_customer,
               CASE WHEN v_group IN ('line', 'order', 'member', 'gender')
                                                                 THEN MIN(f.l_gender)          END AS g_gender,
               CASE WHEN v_group IN ('line', 'order', 'member', 'age_group')
                                                                 THEN MIN(f.l_age_group)       END AS g_age_group,
               CASE WHEN v_group = 'line'
                    THEN MIN(f.l_product)
                    WHEN v_group = 'order'
                    THEN string_agg(f.l_product, ', ' ORDER BY f.l_product)
                    WHEN v_group = 'product'
                    THEN MIN(f.l_product)                                                       END AS g_product,
               CASE WHEN v_group IN ('line', 'product', 'product_type')
                                                                 THEN MIN(f.l_type)            END AS g_type,
               CASE WHEN v_group IN ('line', 'order')            THEN MIN(f.l_status)          END AS g_status,
               CASE WHEN v_group IN ('line', 'product')          THEN MIN(f.l_unit_price)      END AS g_unit_price,
               COUNT(DISTINCT f.l_order_id)                                                         AS g_orders,
               COUNT(DISTINCT f.l_member_id)                                                        AS g_customers,
               SUM(f.l_qty)                                                                         AS g_qty,
               SUM(f.l_amount)                                                                      AS g_amount,
               ROUND(
                   SUM(f.l_amount) FILTER (WHERE f.l_status = 'COMPLETED')
                   / NULLIF(COUNT(DISTINCT f.l_order_id) FILTER (WHERE f.l_status = 'COMPLETED'), 0)
               , 2)                                                                                 AS g_avg_order,
               MAX(f.l_order_datetime)                                                              AS g_latest
        FROM filtered f
        GROUP BY f.grp
    )
    -- 4. SORT and return, with the grand totals on every row
    SELECT g.g_label::TEXT,
           g.g_order_id,
           g.g_order_datetime,
           g.g_customer::TEXT,
           g.g_gender::TEXT,
           g.g_age_group::TEXT,
           g.g_product::TEXT,
           g.g_type::TEXT,
           g.g_status::TEXT,
           ROUND(g.g_unit_price, 2),
           g.g_orders,
           g.g_customers,
           g.g_qty,
           ROUND(g.g_amount, 2),
           g.g_avg_order,
           g.g_latest,
           t.t_orders,
           t.t_customers,
           t.t_qty,
           ROUND(t.t_revenue, 2),
           ROUND(t.t_revenue / NULLIF(t.t_completed_orders, 0), 2)
    FROM grouped g
    CROSS JOIN totals t
    ORDER BY
        -- numbers / dates
        CASE WHEN v_dir = 'DESC' AND v_sort = 'order_date'   THEN g.g_latest END DESC NULLS LAST,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'order_date'   THEN g.g_latest END ASC  NULLS LAST,
        CASE WHEN v_dir = 'DESC' AND v_sort = 'total_amount' THEN g.g_amount END DESC NULLS LAST,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'total_amount' THEN g.g_amount END ASC  NULLS LAST,
        CASE WHEN v_dir = 'DESC' AND v_sort = 'order_count'  THEN g.g_orders END DESC NULLS LAST,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'order_count'  THEN g.g_orders END ASC  NULLS LAST,
        CASE WHEN v_dir = 'DESC' AND v_sort = 'quantity'     THEN g.g_qty    END DESC NULLS LAST,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'quantity'     THEN g.g_qty    END ASC  NULLS LAST,
        -- text
        CASE WHEN v_dir = 'DESC' AND v_sort = 'customer_name' THEN COALESCE(g.g_customer, g.g_label) END DESC,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'customer_name' THEN COALESCE(g.g_customer, g.g_label) END ASC,
        CASE WHEN v_dir = 'DESC' AND v_sort = 'status'        THEN g.g_status END DESC NULLS LAST,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'status'        THEN g.g_status END ASC  NULLS LAST,
        -- 'group' sorts by the label (months by YYYY-MM so they stay in calendar order)
        CASE WHEN v_dir = 'DESC' AND v_sort = 'group'
             THEN CASE WHEN v_group = 'month' THEN g.grp ELSE g.g_label END END DESC,
        CASE WHEN v_dir = 'ASC'  AND v_sort = 'group'
             THEN CASE WHEN v_group = 'month' THEN g.grp ELSE g.g_label END END ASC,
        -- tie-breakers so the order is always stable
        g.g_latest DESC, g.grp;
END;
$$ LANGUAGE plpgsql;
