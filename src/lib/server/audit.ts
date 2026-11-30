import { getPool } from "./db";

/* 业务审计: 与业务变更同事务写入, 记录操作者, 动作, 目标与结果。作者: XiKeOx */

export type AuditEntry = {
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  detail?: unknown;
};

type Queryable = { query: (text: string, values: unknown[]) => Promise<unknown> };

export async function writeAudit(entry: AuditEntry, client?: Queryable): Promise<void> {
  const executor = client ?? getPool();
  await executor.query(
    "INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5, $6)",
    [entry.actorId, entry.actorRole, entry.action, entry.targetType, entry.targetId ?? null, entry.detail === undefined ? null : JSON.stringify(entry.detail)],
  );
}
