-- 006 邮箱与邮箱验证码
-- 账号可绑定一个邮箱, 注册与邮箱变更通过一次性验证码完成
-- 作者: XiKeOx

ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower ON users (lower(email)) WHERE email IS NOT NULL;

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
