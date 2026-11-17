-- =====================================================================
-- ST0525 DBS CA1 - Additional entities for Review and Comment features
-- Run this AFTER the database has been restored (existing 5 tables).
-- The existing tables are NOT modified.
-- =====================================================================

DROP TABLE IF EXISTS public.comment;
DROP TABLE IF EXISTS public.review;

-- ---------------------------------------------------------------------
-- REVIEW
-- One review per member per product. A member who buys the same product
-- in several orders still has ONE review for it, which they can update.
-- ---------------------------------------------------------------------
CREATE TABLE public.review (
    id           SERIAL        PRIMARY KEY,
    member_id    INTEGER       NOT NULL,
    product_id   INTEGER       NOT NULL,
    rating       SMALLINT      NOT NULL,
    review_text  VARCHAR(1000) NOT NULL,
    created_at   TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_review_member  FOREIGN KEY (member_id)  REFERENCES public.member(id),
    CONSTRAINT fk_review_product FOREIGN KEY (product_id) REFERENCES public.product(id),

    CONSTRAINT uq_review_member_product UNIQUE (member_id, product_id),
    CONSTRAINT chk_review_rating        CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT chk_review_text_not_blank CHECK (btrim(review_text) <> ''),
    CONSTRAINT chk_review_updated_after_created CHECK (updated_at >= created_at)
);

-- Speeds up "all reviews for a product" (product page).
-- (member_id lookups are already covered by uq_review_member_product.)
CREATE INDEX idx_review_product_id ON public.review(product_id);


-- ---------------------------------------------------------------------
-- COMMENT
-- A comment belongs to exactly one review.
-- parent_comment_id = NULL  -> top-level comment on the review
-- parent_comment_id = X     -> reply to comment X (any depth)
-- A deleted comment that still has replies is "soft deleted"
-- (deleted_at set, text removed) so the replies under it are kept.
-- ---------------------------------------------------------------------
CREATE TABLE public.comment (
    id                 SERIAL       PRIMARY KEY,
    review_id          INTEGER      NOT NULL,
    member_id          INTEGER      NOT NULL,
    parent_comment_id  INTEGER      NULL,
    comment_text       VARCHAR(500) NULL,
    created_at         TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at         TIMESTAMP WITHOUT TIME ZONE NULL,

    -- Needed so the composite FK below can reference (id, review_id)
    CONSTRAINT uq_comment_id_review UNIQUE (id, review_id),

    -- Deleting a review deletes all of its comments
    CONSTRAINT fk_comment_review FOREIGN KEY (review_id)
        REFERENCES public.review(id) ON DELETE CASCADE,

    CONSTRAINT fk_comment_member FOREIGN KEY (member_id)
        REFERENCES public.member(id),

    -- Self-referencing FK: a reply's parent must exist AND be on the SAME review
    CONSTRAINT fk_comment_parent_same_review FOREIGN KEY (parent_comment_id, review_id)
        REFERENCES public.comment(id, review_id) ON DELETE CASCADE,

    CONSTRAINT chk_comment_not_own_parent CHECK (parent_comment_id IS NULL OR parent_comment_id <> id),

    -- Active comment must have text; soft-deleted comment must not keep text
    CONSTRAINT chk_comment_text_state CHECK (
        (deleted_at IS NULL     AND comment_text IS NOT NULL AND btrim(comment_text) <> '')
     OR (deleted_at IS NOT NULL AND comment_text IS NULL)
    )
);

CREATE INDEX idx_comment_review_id         ON public.comment(review_id);
CREATE INDEX idx_comment_parent_comment_id ON public.comment(parent_comment_id);
