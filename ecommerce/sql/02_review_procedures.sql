-- =====================================================================
-- ST0525 DBS CA1 - REVIEW stored procedures & functions
-- Run AFTER 01_create_review_comment_tables.sql
--
-- Procedures (change data, called with CALL):
--   create_review, update_review, delete_review
-- Functions (read data, called with SELECT):
--   get_reviews
--
-- Error handling: every rule is checked here and broken rules are
-- reported with RAISE EXCEPTION + a standard SQLSTATE code, so the
-- Node.js app can turn the code into the right HTTP status:
--   22023 invalid_parameter_value -> 400 Bad Request
--   42501 insufficient_privilege  -> 403 Forbidden
--   P0002 no_data_found           -> 404 Not Found
--   23505 unique_violation        -> 409 Conflict
-- =====================================================================


-- ---------------------------------------------------------------------
-- create_review
-- A member can only review a product that appears in one of their
-- COMPLETED orders, and only once per product.
--
-- pgAdmin test:  CALL create_review(2, 1, 5, 'Awesome bottle', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE create_review(
    IN  p_member_id   INT,
    IN  p_product_id  INT,
    IN  p_rating      INT,
    IN  p_review_text TEXT,
    OUT o_review_id   INT
)
AS $$
DECLARE
    v_text            TEXT := btrim(p_review_text);
    v_product_name    VARCHAR;
    v_existing_id     INT;
BEGIN
    -- 1. Required fields
    IF p_member_id IS NULL THEN
        RAISE EXCEPTION 'Member ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_product_id IS NULL THEN
        RAISE EXCEPTION 'Product ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_rating IS NULL THEN
        RAISE EXCEPTION 'Rating is required.' USING ERRCODE = '22023';
    END IF;
    IF v_text IS NULL OR v_text = '' THEN
        RAISE EXCEPTION 'Review text is required.' USING ERRCODE = '22023';
    END IF;

    -- 2. Value checks
    IF p_rating NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Rating must be between 1 and 5 (got %).', p_rating USING ERRCODE = '22023';
    END IF;
    IF length(v_text) > 1000 THEN
        RAISE EXCEPTION 'Review text cannot be longer than 1000 characters (got %).', length(v_text)
            USING ERRCODE = '22023';
    END IF;

    -- 3. Member and product must exist
    PERFORM 1 FROM member WHERE id = p_member_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Member with ID % does not exist.', p_member_id USING ERRCODE = 'P0002';
    END IF;

    SELECT name INTO v_product_name FROM product WHERE id = p_product_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product with ID % does not exist.', p_product_id USING ERRCODE = 'P0002';
    END IF;

    -- 4. Business rule: must have bought it in a COMPLETED order
    PERFORM 1
    FROM sale_order so
    JOIN sale_order_item soi ON soi.sale_order_id = so.id
    WHERE so.member_id = p_member_id
      AND soi.product_id = p_product_id
      AND so.status = 'COMPLETED';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'You can only review "%" after an order containing it has been completed.', v_product_name
            USING ERRCODE = '42501';
    END IF;

    -- 5. One review per member per product
    SELECT id INTO v_existing_id
    FROM review
    WHERE member_id = p_member_id AND product_id = p_product_id;
    IF FOUND THEN
        RAISE EXCEPTION 'You have already reviewed "%" (Review ID %). Please update that review instead.',
            v_product_name, v_existing_id USING ERRCODE = '23505';
    END IF;

    -- 6. All good: insert
    INSERT INTO review (member_id, product_id, rating, review_text)
    VALUES (p_member_id, p_product_id, p_rating, v_text)
    RETURNING id INTO o_review_id;
END;
$$ LANGUAGE plpgsql;


-- ---------------------------------------------------------------------
-- update_review
-- Only the author can update. Rating and text are both optional, but at
-- least one must be given; anything not given keeps its current value.
--
-- pgAdmin test:  CALL update_review(2, 1, 4, 'Still good after a month', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE update_review(
    IN  p_member_id   INT,
    IN  p_review_id   INT,
    IN  p_rating      INT,
    IN  p_review_text TEXT,
    OUT o_updated_at  TIMESTAMP
)
AS $$
DECLARE
    v_text     TEXT := NULLIF(btrim(p_review_text), '');
    v_owner_id INT;
BEGIN
    IF p_member_id IS NULL THEN
        RAISE EXCEPTION 'Member ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_review_id IS NULL THEN
        RAISE EXCEPTION 'Review ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_rating IS NULL AND v_text IS NULL THEN
        RAISE EXCEPTION 'Nothing to update. Provide a new rating and/or review text.' USING ERRCODE = '22023';
    END IF;
    IF p_rating IS NOT NULL AND p_rating NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Rating must be between 1 and 5 (got %).', p_rating USING ERRCODE = '22023';
    END IF;
    IF v_text IS NOT NULL AND length(v_text) > 1000 THEN
        RAISE EXCEPTION 'Review text cannot be longer than 1000 characters (got %).', length(v_text)
            USING ERRCODE = '22023';
    END IF;

    -- Review must exist ...
    SELECT member_id INTO v_owner_id FROM review WHERE id = p_review_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Review with ID % does not exist.', p_review_id USING ERRCODE = 'P0002';
    END IF;

    -- ... and belong to this member
    IF v_owner_id <> p_member_id THEN
        RAISE EXCEPTION 'You can only update your own reviews.' USING ERRCODE = '42501';
    END IF;

    UPDATE review
    SET rating      = COALESCE(p_rating, rating),
        review_text = COALESCE(v_text, review_text),
        updated_at  = CURRENT_TIMESTAMP
    WHERE id = p_review_id
    RETURNING updated_at INTO o_updated_at;
END;
$$ LANGUAGE plpgsql;


-- ---------------------------------------------------------------------
-- delete_review
-- Only the author can delete. All comments (and replies) on the review
-- are deleted with it. Returns how many comments were removed.
--
-- pgAdmin test:  CALL delete_review(2, 1, NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE delete_review(
    IN  p_member_id        INT,
    IN  p_review_id        INT,
    OUT o_deleted_comments INT
)
AS $$
DECLARE
    v_owner_id INT;
BEGIN
    IF p_member_id IS NULL THEN
        RAISE EXCEPTION 'Member ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_review_id IS NULL THEN
        RAISE EXCEPTION 'Review ID is required.' USING ERRCODE = '22023';
    END IF;

    SELECT member_id INTO v_owner_id FROM review WHERE id = p_review_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Review with ID % does not exist.', p_review_id USING ERRCODE = 'P0002';
    END IF;

    IF v_owner_id <> p_member_id THEN
        RAISE EXCEPTION 'You can only delete your own reviews.' USING ERRCODE = '42501';
    END IF;

    -- Delete the comments first so we can report how many were removed.
    -- (fk_comment_review is also ON DELETE CASCADE as a safety net.)
    DELETE FROM comment WHERE review_id = p_review_id;
    GET DIAGNOSTICS o_deleted_comments = ROW_COUNT;

    DELETE FROM review WHERE id = p_review_id;
END;
$$ LANGUAGE plpgsql;


-- ---------------------------------------------------------------------
-- get_reviews
-- Pass a member ID   -> all reviews written by that member ("My Reviews")
-- Pass a product ID  -> all reviews for that product (product page)
-- Pass both          -> that member's review of that product
-- Newest / most recently updated first.
--
-- pgAdmin test:  SELECT * FROM get_reviews(2, NULL);
--                SELECT * FROM get_reviews(NULL, 1);
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS get_reviews(INT, INT);
CREATE OR REPLACE FUNCTION get_reviews(
    p_member_id  INT,
    p_product_id INT
)
RETURNS TABLE (
    review_id        INT,
    member_id        INT,
    member_username  VARCHAR,
    product_id       INT,
    product_name     VARCHAR,
    rating           SMALLINT,
    review_text      VARCHAR,
    created_at       TIMESTAMP,
    updated_at       TIMESTAMP,
    comment_count    BIGINT
)
AS $$
BEGIN
    IF p_member_id IS NULL AND p_product_id IS NULL THEN
        RAISE EXCEPTION 'Provide a member ID and/or a product ID.' USING ERRCODE = '22023';
    END IF;

    IF p_member_id IS NOT NULL THEN
        PERFORM 1 FROM member m WHERE m.id = p_member_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Member with ID % does not exist.', p_member_id USING ERRCODE = 'P0002';
        END IF;
    END IF;

    IF p_product_id IS NOT NULL THEN
        PERFORM 1 FROM product p WHERE p.id = p_product_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % does not exist.', p_product_id USING ERRCODE = 'P0002';
        END IF;
    END IF;

    RETURN QUERY
    SELECT r.id,
           r.member_id,
           m.username,
           r.product_id,
           p.name,
           r.rating,
           r.review_text,
           r.created_at,
           r.updated_at,
           COUNT(c.id) FILTER (WHERE c.deleted_at IS NULL)   -- active comments only
    FROM review r
    JOIN member  m ON m.id = r.member_id
    JOIN product p ON p.id = r.product_id
    LEFT JOIN comment c ON c.review_id = r.id
    WHERE (p_member_id  IS NULL OR r.member_id  = p_member_id)
      AND (p_product_id IS NULL OR r.product_id = p_product_id)
    GROUP BY r.id, m.username, p.name
    ORDER BY r.updated_at DESC, r.id DESC;
END;
$$ LANGUAGE plpgsql;
