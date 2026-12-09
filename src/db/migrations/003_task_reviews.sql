-- 003 任务完成互评
-- 评价只在任务完成后由参与双方各提交一次, 同一任务同一评价人唯一
-- 作者: XiKeOx

CREATE TABLE IF NOT EXISTS task_reviews (
  review_id     BIGSERIAL   PRIMARY KEY,
  order_id      VARCHAR(64) NOT NULL REFERENCES tasks (order_id) ON DELETE CASCADE,
  reviewer_id   VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  reviewee_id   VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  reviewer_role VARCHAR(16) NOT NULL,
  rating        SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags          TEXT[]      NOT NULL DEFAULT '{}',
  comment       VARCHAR(200),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uk_task_reviews_reviewer UNIQUE (order_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_task_reviews_reviewee ON task_reviews (reviewee_id, created_at DESC);
COMMENT ON TABLE task_reviews IS '任务互评表: 已完成任务由发布者与接单者各评一次, 评价不可修改';
