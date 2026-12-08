-- 西科牛平台数据库结构定义
-- 目标环境: PostgreSQL 17(嵌入式实例, 库与账号由应用自动创建)
-- 时间列统一使用 TIMESTAMPTZ, 应用侧按 UTC 处理
-- 表与枚举均可重复执行, 由应用在首次运行时应用本文件
-- 作者: XiKeOx

DO $$ BEGIN CREATE TYPE system_role_enum AS ENUM ('user', 'reviewer', 'admin', 'developer'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE user_status_enum AS ENUM ('active', 'disabled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE task_type_enum AS ENUM ('代取', '代送', '代买'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE task_status_enum AS ENUM ('待审核', '待接单', '已接单', '进行中', '待确认', '已完成', '已取消', '已驳回'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  user_id              VARCHAR(32)  PRIMARY KEY,
  display_name         VARCHAR(40)  NOT NULL,
  email                VARCHAR(120),
  password_hash        VARCHAR(255) NOT NULL,
  role                 system_role_enum NOT NULL DEFAULT 'user',
  status               user_status_enum NOT NULL DEFAULT 'active',
  verified             BOOLEAN      NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ(0) NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower ON users (lower(email)) WHERE email IS NOT NULL;
COMMENT ON TABLE users IS '平台用户表: 学号即登录账号, email 为可选绑定邮箱, role 为四类系统角色, status 为账号状态, 开发者创建的账号需首次登录改密';

CREATE TABLE IF NOT EXISTS email_verifications (
  verification_id BIGSERIAL PRIMARY KEY,
  email           VARCHAR(120) NOT NULL,
  purpose         VARCHAR(16) NOT NULL,
  user_id         VARCHAR(32),
  code_hash       VARCHAR(255) NOT NULL,
  attempts        SMALLINT NOT NULL DEFAULT 0,
  expires_at      TIMESTAMPTZ NOT NULL,
  consumed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_lookup ON email_verifications (email, purpose, created_at DESC);
COMMENT ON TABLE email_verifications IS '邮箱验证码: 注册与邮箱变更各用一次, 验证码只保存摘要, 有过期时间与尝试次数';

CREATE TABLE IF NOT EXISTS sessions (
  token      VARCHAR(64) PRIMARY KEY,
  user_id    VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
COMMENT ON TABLE sessions IS '登录会话表: 过期即失效, 角色或状态变更后由服务层清除';

CREATE TABLE IF NOT EXISTS tasks (
  order_id          VARCHAR(64)   PRIMARY KEY,
  title             VARCHAR(40)   NOT NULL,
  order_type        task_type_enum NOT NULL,
  publisher_id      VARCHAR(32)   NOT NULL REFERENCES users (user_id),
  taker_id          VARCHAR(32)   REFERENCES users (user_id),
  pickup_location   VARCHAR(60)   NOT NULL,
  delivery_location VARCHAR(60)   NOT NULL,
  expect_time       TIMESTAMPTZ   NOT NULL,
  fee               NUMERIC(10,2) NOT NULL,
  item_note         VARCHAR(200),
  status            task_status_enum NOT NULL DEFAULT '待审核',
  proof_url         TEXT,
  cancel_reason     VARCHAR(200),
  cancel_by         VARCHAR(32),
  reviewed_by       VARCHAR(32)   REFERENCES users (user_id),
  review_note       VARCHAR(200),
  reviewed_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_market ON tasks (status, created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_publisher ON tasks (publisher_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_taker ON tasks (taker_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_review ON tasks (status, created_at DESC);
COMMENT ON TABLE tasks IS '跑腿任务表: 前置审核后进入待接单, reviewed_by 与 review_note 记录审核结论';

CREATE TABLE IF NOT EXISTS tickets (
  ticket_id    VARCHAR(64) PRIMARY KEY,
  type         VARCHAR(16) NOT NULL,
  title        VARCHAR(60) NOT NULL,
  body         VARCHAR(1000) NOT NULL,
  requester_id VARCHAR(32) NOT NULL REFERENCES users (user_id),
  target_type  VARCHAR(16),
  target_id    VARCHAR(64),
  status       VARCHAR(16) NOT NULL DEFAULT '待受理',
  priority     VARCHAR(8) NOT NULL DEFAULT '普通',
  assignee_id  VARCHAR(32),
  resolution   VARCHAR(500),
  copy_of      VARCHAR(64),
  created_by   VARCHAR(32),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at  TIMESTAMPTZ,
  closed_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_tickets_queue ON tickets (type, status, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON tickets (requester_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets (assignee_id, status);
COMMENT ON TABLE tickets IS '工单表: 举报, 账号申诉, 任务争议, 认证申请与系统反馈统一承载';

CREATE TABLE IF NOT EXISTS ticket_messages (
  message_id BIGSERIAL PRIMARY KEY,
  ticket_id  VARCHAR(64) NOT NULL REFERENCES tickets (ticket_id) ON DELETE CASCADE,
  author_id  VARCHAR(32),
  visibility VARCHAR(16) NOT NULL,
  body       VARCHAR(1000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS ticket_events (
  event_id    BIGSERIAL PRIMARY KEY,
  ticket_id   VARCHAR(64) NOT NULL REFERENCES tickets (ticket_id) ON DELETE CASCADE,
  actor_id    VARCHAR(32),
  action      VARCHAR(32) NOT NULL,
  from_status VARCHAR(16),
  to_status   VARCHAR(16),
  detail      JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket ON ticket_events (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id BIGSERIAL PRIMARY KEY,
  recipient_id    VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  category        VARCHAR(16) NOT NULL,
  event_key       VARCHAR(48) NOT NULL,
  title           VARCHAR(80) NOT NULL,
  body            VARCHAR(300),
  ref_type        VARCHAR(16),
  ref_id          VARCHAR(64),
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications (recipient_id, is_read, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_dedupe ON notifications (recipient_id, event_key, ref_type, ref_id) NULLS NOT DISTINCT;

CREATE TABLE IF NOT EXISTS conversations (
  conversation_id VARCHAR(64) PRIMARY KEY,
  type            VARCHAR(16) NOT NULL,
  ref_type        VARCHAR(16),
  ref_id          VARCHAR(64),
  title           VARCHAR(80) NOT NULL,
  created_by      VARCHAR(32) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_conversations_ref ON conversations (ref_type, ref_id);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id VARCHAR(64) NOT NULL REFERENCES conversations (conversation_id) ON DELETE CASCADE,
  user_id         VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  last_read_at    TIMESTAMPTZ,
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conversation_members_user ON conversation_members (user_id);

CREATE TABLE IF NOT EXISTS conversation_messages (
  message_id      BIGSERIAL PRIMARY KEY,
  conversation_id VARCHAR(64) NOT NULL REFERENCES conversations (conversation_id) ON DELETE CASCADE,
  author_id       VARCHAR(32),
  body            VARCHAR(1000) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_conversation_messages ON conversation_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  log_id      BIGSERIAL PRIMARY KEY,
  actor_id    VARCHAR(32) NOT NULL,
  actor_role  VARCHAR(16) NOT NULL,
  action      VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id   VARCHAR(64),
  detail      JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action, created_at DESC);
COMMENT ON TABLE audit_logs IS '业务审计表: 只追加, 不提供删除入口';

CREATE TABLE IF NOT EXISTS settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_by VARCHAR(32),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE settings IS '系统设置表: 功能开关与维护模式, 仅开发者可写';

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

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
