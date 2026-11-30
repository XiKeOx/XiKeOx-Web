import type { PoolClient } from "pg";
import { ApiError } from "./api";
import { getPool, withClient } from "./db";
import { writeAudit } from "./audit";
import { log } from "./logging/logger";
import type { SessionUser } from "./authz";

/* 系统设置: settings 表键值结构, 仅开发者可写, 变更写入审计与系统级日志。作者: XiKeOx */

export const SETTING_DEFINITIONS = {
  "maintenance.enabled": {
    label: "维护模式",
    description: "开启后限制普通用户的新建与提交, 仅保留查看与申诉入口",
    fallback: false,
  },
  "feature.registration": {
    label: "开放注册",
    description: "关闭后停止自助注册, 账号改由开发者创建",
    fallback: true,
  },
  "feature.task.review": {
    label: "任务前置审核",
    description: "开启后新发布任务需审核通过才进入任务大厅",
    fallback: true,
  },
  "feature.ticket.certification": {
    label: "认证申请工单",
    description: "开启后允许普通用户提交校内认证申请工单",
    fallback: false,
  },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;
export type SettingValue = boolean;
export type SettingsMap = Record<SettingKey, SettingValue>;

export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[];

export function isSettingKey(value: string): value is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_DEFINITIONS, value);
}

export function defaultSettings(): SettingsMap {
  const output = {} as SettingsMap;
  for (const key of SETTING_KEYS) output[key] = SETTING_DEFINITIONS[key].fallback;
  return output;
}

/* 当前设置项全部为布尔开关, 后续新增类型时在此扩充 */
export function settingValueType(_key: SettingKey): "boolean" {
  return "boolean";
}

/* 读取设置: 表内缺失的键回落到默认值, 未知键忽略 */
export async function readSettings(client?: PoolClient): Promise<SettingsMap> {
  const output = defaultSettings();
  try {
    const executor = client ?? getPool();
    const result = await executor.query("SELECT key, value FROM settings");
    for (const row of result.rows as { key: string; value: unknown }[]) {
      if (!isSettingKey(row.key)) continue;
      if (typeof row.value === "boolean") output[row.key] = row.value;
    }
  } catch {
    /* 数据库不可用时返回默认值, 避免设置读取影响业务 */
  }
  return output;
}

export async function isSettingEnabled(key: SettingKey): Promise<boolean> {
  return (await readSettings())[key];
}

export function validateSettingsPayload(body: unknown): Partial<SettingsMap> {
  if (!body || typeof body !== "object") throw new ApiError(400, "请求体格式不正确");
  const source = body as { changes?: unknown; key?: unknown; value?: unknown };
  const changes: Record<string, unknown> = {};
  if (source.changes && typeof source.changes === "object") {
    for (const [key, value] of Object.entries(source.changes as Record<string, unknown>)) changes[key] = value;
  } else if (typeof source.key === "string") {
    changes[source.key] = source.value;
  }
  const entries = Object.entries(changes);
  if (entries.length === 0) throw new ApiError(400, "请提供要修改的设置项");
  const output: Partial<SettingsMap> = {};
  for (const [key, value] of entries) {
    if (!isSettingKey(key)) throw new ApiError(400, "未知的设置项: " + key);
    if (typeof value !== "boolean") throw new ApiError(400, "设置项 " + key + " 只接受布尔值");
    output[key] = value;
  }
  return output;
}

/* 更新设置: 事务内逐项写入并写审计, 同时记录一条系统级日志 */
export async function updateSettings(actor: SessionUser, changes: Partial<SettingsMap>): Promise<SettingsMap> {
  if (actor.role !== "developer") throw new ApiError(403, "仅开发者可以修改系统设置");
  const entries = Object.entries(changes) as [SettingKey, SettingValue][];
  if (entries.length === 0) throw new ApiError(400, "请提供要修改的设置项");
  await withClient(async client => {
    await client.query("BEGIN");
    try {
      for (const [key, value] of entries) {
        await client.query(
          "INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()",
          [key, JSON.stringify(value), actor.user_id],
        );
      }
      await writeAudit({
        actorId: actor.user_id,
        actorRole: actor.role,
        action: "settings.update",
        targetType: "settings",
        targetId: entries.map(([key]) => key).join(","),
        detail: Object.fromEntries(entries),
      }, client);
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败保留原异常 */ }
      throw error;
    }
  });
  log.info({
    scope: "system",
    event: "settings.updated",
    msg: "系统设置已更新",
    actorId: actor.user_id,
    actorRole: actor.role,
    detail: { changes: Object.fromEntries(entries) },
  });
  return readSettings();
}

/* 设置项展示结构, 供开发者系统页与接口返回 */
export async function settingsView(): Promise<{ key: SettingKey; label: string; description: string; type: string; value: SettingValue }[]> {
  const values = await readSettings();
  return SETTING_KEYS.map(key => ({
    key,
    label: SETTING_DEFINITIONS[key].label,
    description: SETTING_DEFINITIONS[key].description,
    type: settingValueType(key),
    value: values[key],
  }));
}
