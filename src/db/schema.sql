-- 西科牛平台数据库结构定义
-- 目标环境: PostgreSQL 17(嵌入式实例,库与账号由应用自动创建)
-- 时间列统一使用 TIMESTAMPTZ,应用侧按 UTC 处理
-- 表与枚举均可重复执行,由应用在首次运行时应用本文件
-- 作者: XiKeOx

DO $$ BEGIN CREATE TYPE user_role_enum AS ENUM ('publisher', 'runner'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE task_type_enum AS ENUM ('代取', '代送', '代买'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE task_status_enum AS ENUM ('待接单', '已接单', '进行中', '待确认', '已完成', '已取消'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  user_id       VARCHAR(32)  PRIMARY KEY,
  display_name  VARCHAR(40)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          user_role_enum NOT NULL DEFAULT 'publisher',
  verified      BOOLEAN      NOT NULL DEFAULT TRUE,
  is_admin      BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE users IS '平台用户表: 学号即登录账号,口令为 s1$盐hex$摘要hex 的 scrypt 派生,role 为业务身份,is_admin 为管理端系统角色';

CREATE TABLE IF NOT EXISTS sessions (
  token      VARCHAR(64) PRIMARY KEY,
  user_id    VARCHAR(32) NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
COMMENT ON TABLE sessions IS '登录会话表: 过期即失效,不保留宽限期';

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
  status            task_status_enum NOT NULL DEFAULT '待接单',
  proof_url         TEXT,
  cancel_reason     VARCHAR(200),
  cancel_by         VARCHAR(32),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_market ON tasks (status, created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_publisher ON tasks (publisher_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_taker ON tasks (taker_id, updated_at);
COMMENT ON TABLE tasks IS '跑腿任务表: item_note/proof_url/cancel_reason/cancel_by 仅任务参与者可见,updated_at 由服务层每次迁移时刷新';
