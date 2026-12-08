-- 004 任务事件时间线
-- 记录任务从发布到结束的每次状态迁移, 供参与方与处理角色核对处理过程
-- 作者: XiKeOx

CREATE TABLE IF NOT EXISTS task_events (
  event_id    BIGSERIAL   PRIMARY KEY,
  order_id    VARCHAR(64) NOT NULL REFERENCES tasks (order_id) ON DELETE CASCADE,
  actor_id    VARCHAR(32),
  action      VARCHAR(32) NOT NULL,
  from_status VARCHAR(16),
  to_status   VARCHAR(16),
  detail      JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_events_order ON task_events (order_id, created_at);
COMMENT ON TABLE task_events IS '任务事件表: 发布, 审核, 接单, 进度, 确认, 取消与超时下架的事件记录';
