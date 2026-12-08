"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { ConfirmButton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROLE_LABELS } from "@/lib/roles";
import styles from "../logs/_components/panel.module.css";
import { describeError, formatBytes, formatDateTime, formatUptime } from "../logs/_components/panel-ui";

/* 系统运维页: 健康检查, 表计数, 日志占用与功能开关, 仅开发者可见。作者: XiKeOx */

type HealthData = {
  status: "ok" | "degraded";
  version: string;
  node: string;
  runtime: string;
  startedAt: string;
  uptimeSeconds: number;
  database: { ok: boolean; latencyMs: number; error?: string };
  tables: { name: string; rows: number }[];
  logs: {
    dir: string;
    files: number;
    bytes: number;
    degraded: boolean;
    error?: string;
    ring: { size: number; capacity: number };
    retention: { days: number; maxFiles: number; maxBytes: number };
  };
  settingsItems: { key: string; label: string; description: string; type: string; value: boolean }[];
};

const TABLE_LABELS: Record<string, string> = {
  users: "账号",
  sessions: "登录会话",
  tasks: "跑腿任务",
  tickets: "工单",
  audit_logs: "业务审计",
  settings: "系统设置",
  notifications: "通知",
  conversations: "私信会话",
};

export function SystemConsole({ viewer }: { viewer: { display_name: string; role: "developer" } }) {
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await adminRequest<HealthData>("/api/dev/system");
      if (!mounted.current) return;
      setHealth(result);
      setLoadError("");
    } catch (error) {
      if (!mounted.current) return;
      setLoadError(describeError(error, "系统状态读取失败"));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  async function toggleSetting(key: string, value: boolean) {
    setBusy(key);
    try {
      await adminRequest<unknown>("/api/dev/settings", {
        method: "PATCH",
        body: JSON.stringify({ key, value }),
      });
      await load();
      setNotice({ message: "设置已更新并写入审计", kind: "success" });
    } catch (error) {
      setNotice({ message: describeError(error, "设置未更新"), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  const maintenance = health?.settingsItems.find(item => item.key === "maintenance.enabled")?.value === true;

  return (
    <div className="admin-stack">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SYSTEM OPERATIONS</p>
          <h1>系统运维</h1>
          <p className="muted">当前身份: {ROLE_LABELS.developer} {viewer.display_name} · 健康检查每 30 秒刷新一次</p>
        </div>
        <div className="admin-actions">
          <Link className="button secondary" href="/admin/logs"><Icon name="file" size={16} />分级日志</Link>
          <button type="button" className="button secondary" onClick={() => void load()}>刷新</button>
        </div>
      </div>

      {maintenance && <p className="admin-hint" role="status">维护模式已开启, 普通用户的新建与提交入口受限。</p>}
      {loadError && <p className="admin-error" role="alert"><Icon name="info" size={16} />{loadError}</p>}

      <div className="stats-row">
        <div className="stat-card">
          <span>运行状态</span>
          <strong>{health ? (health.status === "ok" ? "正常" : "降级") : "-"}</strong>
          <small className="admin-sub">{health ? "版本 " + health.version + " · " + health.runtime : "读取中"}</small>
        </div>
        <div className="stat-card">
          <span>数据库</span>
          <strong>{health ? (health.database.ok ? "连通" : "异常") : "-"}</strong>
          <small className="admin-sub">{health ? (health.database.ok ? "往返 " + health.database.latencyMs + " ms" : health.database.error ?? "连接失败") : "读取中"}</small>
        </div>
        <div className="stat-card">
          <span>运行时长</span>
          <strong>{health ? formatUptime(health.uptimeSeconds) : "-"}</strong>
          <small className="admin-sub">{health ? "启动于 " + formatDateTime(health.startedAt) : "读取中"}</small>
        </div>
        <div className="stat-card">
          <span>日志占用</span>
          <strong>{health ? health.logs.files : "-"}</strong>
          <small className="admin-sub">{health ? formatBytes(health.logs.bytes) + " · 环形缓冲 " + health.logs.ring.size + "/" + health.logs.ring.capacity : "读取中"}</small>
        </div>
      </div>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>运行信息</h2>
            <p>版本与进程模式, 日志目录, 保留策略与落盘状态。</p>
          </div>
        </div>
        <div className={styles.kv}>
          <b>版本</b><span>{health?.version ?? "-"}</span>
          <b>Node 与模式</b><span>{health ? health.node + " · " + health.runtime : "-"}</span>
          <b>日志目录</b><span className={styles.fileName}>{health?.logs.dir ?? "-"}</span>
          <b>保留策略</b><span>{health ? health.logs.retention.days + " 天 / " + health.logs.retention.maxFiles + " 个文件 / 单文件 " + formatBytes(health.logs.retention.maxBytes) : "-"}</span>
          <b>落盘状态</b>
          <span>
            {health ? (
              health.logs.degraded
                ? <span className="admin-badge warn">已降级{health.logs.error ? " · " + health.logs.error : ""}</span>
                : <span className="admin-badge ok">正常写入</span>
            ) : "-"}
          </span>
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>数据表计数</h2>
            <p>{health ? health.tables.length + " 张可读数据表, 用于快速确认业务数据量。" : "读取中"}</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th scope="col">数据表</th><th scope="col">名称</th><th scope="col">行数</th></tr>
            </thead>
            <tbody>
              {(health?.tables ?? []).map(table => (
                <tr key={table.name}>
                  <td><span className={styles.mono}>{table.name}</span></td>
                  <td>{TABLE_LABELS[table.name] ?? "-"}</td>
                  <td>{table.rows}</td>
                </tr>
              ))}
              {health && health.tables.length === 0 && <tr><td colSpan={3}>暂无可读取的数据表</td></tr>}
              {!health && <tr><td colSpan={3}>读取中...</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>功能开关</h2>
            <p>修改立即生效并写入业务审计, 同时记录一条系统级日志; 变更需二次点击确认。</p>
          </div>
        </div>
        <div className={styles.switchList}>
          {(health?.settingsItems ?? []).map(item => (
            <div className={styles.switchRow} key={item.key}>
              <div className={styles.switchText}>
                <strong>{item.label}{item.value ? " · 已开启" : " · 已关闭"}</strong>
                <small>{item.description}</small>
                <small className={styles.fileName}>{item.key}</small>
              </div>
              <ConfirmButton
                className={`button ${item.value ? "secondary" : "primary"}`}
                confirmText="再次点击确认切换"
                disabled={busy === item.key}
                onConfirm={() => void toggleSetting(item.key, !item.value)}
              >
                {busy === item.key ? "提交中" : item.value ? "切换为关闭" : "切换为开启"}
              </ConfirmButton>
            </div>
          ))}
          {!health && <p className="admin-empty">正在读取设置...</p>}
        </div>
      </section>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}
