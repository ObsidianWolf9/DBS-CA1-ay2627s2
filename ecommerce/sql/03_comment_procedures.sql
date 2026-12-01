-- =====================================================================
-- ST0525 DBS CA1 - COMMENT stored procedures & functions
-- Run AFTER 02_review_procedures.sql
--
-- Procedures (change data, called with CALL):
--   create_comment, delete_comment
-- Functions (read data, called with SELECT):
--   get_comments
--
-- Same SQLSTATE codes as the review procedures:
--   22023 -> 400, 42501 -> 403, P0002 -> 404
-- =====================================================================


-- ---------------------------------------------------------------------
-- create_comment
-- p_parent_comment_id = NULL -> top-level comment on the review
-- p_parent_comment_id = X    -> reply to comment X (any depth)
--
-- Rules
--   * The review author may NOT post a top-level comment on their own
--     review, but may reply to other members' comments on it.
--   * A reply must be on the same review as its parent.
--   * You cannot reply to a deleted comment.
--
-- pgAdmin test:  CALL create_comment(3, 1, NULL, 'Agree, great bottle!', NULL);
--                CALL create_comment(2, 1, 1,    'Thanks Jane!', NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE create_comment(
    IN  p_member_id          INT,
    IN  p_review_id          INT,
    IN  p_parent_comment_id  INT,
    IN  p_comment_text       TEXT,
    OUT o_comment_id         INT
)
AS $$
DECLARE
    v_text              TEXT := btrim(p_comment_text);
    v_review_author_id  INT;
    v_parent_review_id  INT;
    v_parent_deleted_at TIMESTAMP;
BEGIN
    -- 1. Required fields and length
    IF p_member_id IS NULL THEN
        RAISE EXCEPTION 'Member ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_review_id IS NULL THEN
        RAISE EXCEPTION 'Review ID is required.' USING ERRCODE = '22023';
    END IF;
    IF v_text IS NULL OR v_text = '' THEN
        RAISE EXCEPTION 'Comment text is required.' USING ERRCODE = '22023';
    END IF;
    IF length(v_text) > 500 THEN
        RAISE EXCEPTION 'Comment cannot be longer than 500 characters (got %).', length(v_text)
            USING ERRCODE = '22023';
    END IF;

    -- 2. Member and review must exist
    PERFORM 1 FROM member WHERE id = p_member_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Member with ID % does not exist.', p_member_id USING ERRCODE = 'P0002';
    END IF;

    SELECT member_id INTO v_review_author_id FROM review WHERE id = p_review_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Review with ID % does not exist.', p_review_id USING ERRCODE = 'P0002';
    END IF;

    IF p_parent_comment_id IS NULL THEN
        -- 3a. Top-level comment: not allowed on your own review
        IF v_review_author_id = p_member_id THEN
            RAISE EXCEPTION 'You cannot add a top-level comment to your own review. You can reply to comments from other members instead.'
                USING ERRCODE = '42501';
        END IF;
    ELSE
        -- 3b. Reply: parent must exist, be on the same review, and not be deleted
        SELECT review_id, deleted_at
        INTO v_parent_review_id, v_parent_deleted_at
        FROM comment
        WHERE id = p_parent_comment_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'The comment you are replying to (ID %) does not exist.', p_parent_comment_id
                USING ERRCODE = 'P0002';
        END IF;
        IF v_parent_review_id <> p_review_id THEN
            RAISE EXCEPTION 'Comment % belongs to review %, not review %. A reply must be on the same review.',
                p_parent_comment_id, v_parent_review_id, p_review_id USING ERRCODE = '22023';
        END IF;
        IF v_parent_deleted_at IS NOT NULL THEN
            RAISE EXCEPTION 'You cannot reply to a comment that has been deleted.' USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 4. Insert
    INSERT INTO comment (review_id, member_id, parent_comment_id, comment_text)
    VALUES (p_review_id, p_member_id, p_parent_comment_id, v_text)
    RETURNING id INTO o_comment_id;
END;
$$ LANGUAGE plpgsql;


-- ---------------------------------------------------------------------
-- get_comments
-- Returns comments as a tree, in the order they should be displayed:
-- each comment is followed by all of its replies (depth-first), using a
-- RECURSIVE CTE. "depth" says how far to indent (0 = top-level).
--
-- Pass a review ID  -> comments on that one review
-- Pass a product ID -> comments on every review of that product
--                      (one query for the whole product page)
--
-- Deleted comments that still have replies are returned with
-- is_deleted = TRUE and no text/author, so the thread stays intact.
--
-- pgAdmin test:  SELECT * FROM get_comments(1, NULL);
--                SELECT * FROM get_comments(NULL, 1);
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS get_comments(INT, INT);
CREATE OR REPLACE FUNCTION get_comments(
    p_review_id  INT,
    p_product_id INT
)
RETURNS TABLE (
    comment_id         INT,
    review_id          INT,
    parent_comment_id  INT,
    member_id          INT,
    member_username    VARCHAR,
    comment_text       VARCHAR,
    created_at         TIMESTAMP,
    is_deleted         BOOLEAN,
    depth              INT,
    reply_count        BIGINT
)
AS $$
BEGIN
    IF p_review_id IS NULL AND p_product_id IS NULL THEN
        RAISE EXCEPTION 'Provide a review ID or a product ID.' USING ERRCODE = '22023';
    END IF;

    IF p_review_id IS NOT NULL THEN
        PERFORM 1 FROM review r WHERE r.id = p_review_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Review with ID % does not exist.', p_review_id USING ERRCODE = 'P0002';
        END IF;
    END IF;

    IF p_product_id IS NOT NULL THEN
        PERFORM 1 FROM product p WHERE p.id = p_product_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product with ID % does not exist.', p_product_id USING ERRCODE = 'P0002';
        END IF;
    END IF;

    RETURN QUERY
    WITH RECURSIVE thread AS (
        -- Anchor: top-level comments of the selected review(s)
        SELECT c.id, c.review_id, c.parent_comment_id, c.member_id,
               c.comment_text, c.created_at, c.deleted_at,
               0 AS lvl,
               ARRAY[c.id] AS path              -- used to sort replies under their parent
        FROM comment c
        JOIN review r ON r.id = c.review_id
        WHERE c.parent_comment_id IS NULL
          AND (p_review_id  IS NULL OR c.review_id  = p_review_id)
          AND (p_product_id IS NULL OR r.product_id = p_product_id)

        UNION ALL

        -- Recursive step: replies to anything already in the thread
        SELECT c.id, c.review_id, c.parent_comment_id, c.member_id,
               c.comment_text, c.created_at, c.deleted_at,
               t.lvl + 1,
               t.path || c.id
        FROM comment c
        JOIN thread t ON c.parent_comment_id = t.id
    )
    SELECT t.id,
           t.review_id,
           t.parent_comment_id,
           CASE WHEN t.deleted_at IS NULL THEN t.member_id END,
           CASE WHEN t.deleted_at IS NULL THEN m.username  END,
           t.comment_text,                                   -- already NULL when deleted
           t.created_at,
           t.deleted_at IS NOT NULL,
           t.lvl,
           (SELECT COUNT(*) FROM comment ch WHERE ch.parent_comment_id = t.id AND ch.deleted_at IS NULL)
    FROM thread t
    JOIN member m ON m.id = t.member_id
    ORDER BY t.review_id, t.path;
END;
$$ LANGUAGE plpgsql;


-- ---------------------------------------------------------------------
-- delete_comment
-- Only the comment's author can delete it.
--   * No replies        -> row is removed (hard delete)
--   * Has replies       -> "soft delete": text removed, deleted_at set,
--                          so the replies under it are not lost
--   * After a hard delete, any soft-deleted ancestors that are now left
--     with no replies are cleaned up too.
-- o_result returns 'DELETED' or 'SOFT_DELETED'.
--
-- pgAdmin test:  CALL delete_comment(3, 1, NULL);
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE delete_comment(
    IN  p_member_id  INT,
    IN  p_comment_id INT,
    OUT o_result     VARCHAR
)
AS $$
DECLARE
    v_owner_id   INT;
    v_parent_id  INT;
    v_deleted_at TIMESTAMP;
BEGIN
    IF p_member_id IS NULL THEN
        RAISE EXCEPTION 'Member ID is required.' USING ERRCODE = '22023';
    END IF;
    IF p_comment_id IS NULL THEN
        RAISE EXCEPTION 'Comment ID is required.' USING ERRCODE = '22023';
    END IF;

    SELECT member_id, parent_comment_id, deleted_at
    INTO v_owner_id, v_parent_id, v_deleted_at
    FROM comment
    WHERE id = p_comment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Comment with ID % does not exist.', p_comment_id USING ERRCODE = 'P0002';
    END IF;
    IF v_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Comment % has already been deleted.', p_comment_id USING ERRCODE = 'P0002';
    END IF;
    IF v_owner_id <> p_member_id THEN
        RAISE EXCEPTION 'You can only delete your own comments.' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM comment WHERE parent_comment_id = p_comment_id;
    IF FOUND THEN
        -- Has replies: keep the row as a placeholder
        UPDATE comment
        SET comment_text = NULL,
            deleted_at   = CURRENT_TIMESTAMP
        WHERE id = p_comment_id;
        o_result := 'SOFT_DELETED';
    ELSE
        -- No replies: remove it
        DELETE FROM comment WHERE id = p_comment_id;
        o_result := 'DELETED';

        -- Clean up: walk up the thread and remove soft-deleted parents
        -- that no longer have any replies.
        WHILE v_parent_id IS NOT NULL LOOP
            PERFORM 1 FROM comment WHERE parent_comment_id = v_parent_id;
            EXIT WHEN FOUND;                                   -- parent still has replies

            DELETE FROM comment
            WHERE id = v_parent_id AND deleted_at IS NOT NULL
            RETURNING parent_comment_id INTO v_parent_id;
            EXIT WHEN NOT FOUND;                               -- parent is active, keep it
        END LOOP;
    END IF;
END;
$$ LANGUAGE plpgsql;
