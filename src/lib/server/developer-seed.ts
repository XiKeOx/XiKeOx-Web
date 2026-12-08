import { getPool } from "./db";
import { DEVELOPER_ACCOUNT } from "./developer.config";

/* 开发者技术身份: 凭证只在配置文件中, 数据库只保留一条不可登录的身份行,
   用于外键, 通知, 审核留痕与会话; 口令字段写入不可用占位, 普通登录也会拒绝开发者角色。作者: XiKeOx */

export async function seedDeveloper(): Promise<void> {
  const { username, displayName, createdAt } = DEVELOPER_ACCOUNT;
  await getPool().query(
    "INSERT INTO users (user_id, display_name, role, status, verified, must_change_password, password_hash, created_at)"
    + " VALUES ($1, $2, 'developer', 'active', TRUE, FALSE, '!', $3)"
    + " ON CONFLICT (user_id) DO UPDATE SET role = 'developer', status = 'active', display_name = EXCLUDED.display_name",
    [username, displayName, createdAt],
  );
}
