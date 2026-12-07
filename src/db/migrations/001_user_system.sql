-- 001 用户系统角色与工单模型迁移
-- 仅作用于已存在的旧库, 新库由 schema.sql 直接建立最新结构
-- 作者: XiKeOx

DO $$ BEGIN CREATE TYPE system_role_enum AS ENUM ('user', 'reviewer', 'admin', 'developer'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE user_status_enum AS ENUM ('active', 'disabled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS status user_status_enum NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE system_role_enum USING (
  CASE
    WHEN is_admin THEN 'admin'::system_role_enum
    ELSE 'user'::system_role_enum
  END
);
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
ALTER TABLE users DROP COLUMN IF EXISTS is_admin;

ALTER TYPE task_status_enum ADD VALUE IF NOT EXISTS '待审核';
ALTER TYPE task_status_enum ADD VALUE IF NOT EXISTS '已驳回';

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(32) REFERENCES users (user_id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS review_note VARCHAR(200);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_tasks_review ON tasks (status, created_at DESC);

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

CREATE TABLE IF NOT EXISTS settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_by VARCHAR(32),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
