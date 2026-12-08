"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { ConfirmButton } from "@/components/ui";
import { Icon } from "@/components/icons";
import {
  LEVEL_LABELS,
  LOG_LEVELS,
  SCOPE_HINTS,
  SCOPE_LABELS,
  visibleScopes,
  type LogLevel,
  type LogRecord,
  type LogScope,
} from "@/lib/logs/scopes";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import styles from "./_components/panel.module.css";
import { describeError, downloadResponse, formatBytes, formatDateTime, toDateTimeInput } from "./_components/panel-ui";

/* 分级日志面板: 按可见层级切换, 级别与时间筛选, 实时跟随, 详情展开与导出, 开发者额外管理原始文件。作者: XiKeOx */

type Viewer = { user_id: string; display_name: string; role: Role };

type LogQueryData = {
  items: LogRecord[];
  page: number;
  pageSize: number;
  total: number;
  exact: boolean;
  hasMore: boolean;
  scopes: LogScope[];
  source: "live" | "history";
  degraded: boolean;
};

type LogStatsData = {
  scopes: LogScope[];
  total: number;
  byScope: Record<string, number>;
  byLevel: Record<string, number>;
  live: { size: number; capacity: number };
  files: { dir: string; files: number; bytes: number } | null;
  retention: { days: number; maxFiles: number; maxBytes: number };
  degraded: boolean;
  truncated: boolean;
};

type RawFilesData = {
  dir: string;
  files: { name: string; bytes: number; modifiedAt: string }[];
  count: number;
  bytes: number;
  retention: { days: number; maxFiles: number; maxBytes: number };
  degraded: boolean;
  error?: string;
};

type Filters = {
  scope: LogScope | "all";
  level: LogLevel | "all";
  from: string;
  to: string;
  keyword: string;
  actorId: string;
  path: string;
  pageSize: number;
};

const PAGE_SIZES = [20, 50, 100, 200];

function initialFilters(): Filters {
  const now = new Date();
  return {
    scope: "all",
    level: "all",
    from: toDateTimeInput(new Date(now.getTime() - 60 * 60 * 1000)),
    to: toDateTimeInput(now),
    keyword: "",
    actorId: "",
    path: "",
    pageSize: 50,
  };
}

function buildQuery(filters: Filters, source: "live" | "history", page: number): string {
  const params = new URLSearchParams();
  if (filters.scope !== "all") params.set("scope", filters.scope);
  if (filters.level !== "all") params.set("level", filters.level);
  const from = filters.from ? new Date(filters.from) : null;
  const to = filters.to ? new Date(filters.to) : null;
  if (from && !Number.isNaN(from.getTime())) params.set("from", String(from.getTime()));
  if (to && !Number.isNaN(to.getTime())) params.set("to", String(to.getTime()));
  if (filters.keyword.trim()) params.set("keyword", filters.keyword.trim());
  if (filters.actorId.trim()) params.set("actorId", filters.actorId.trim());
  if (filters.path.trim()) params.set("path", filters.path.trim());
  params.set("source", source);
  params.set("page", String(page));
  params.set("pageSize", String(filters.pageSize));
  return params.toString();
}

function levelClass(level: LogLevel): string {
  if (level === "debug") return styles.levelDebug;
  if (level === "warn") return styles.levelWarn;
  if (level === "error") return styles.levelError;
  return styles.levelInfo;
}

export function LogConsole({ viewer }: { viewer: Viewer }) {
  const scopes = visibleScopes(viewer.role);
  const developer = viewer.role === "developer";
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [applied, setApplied] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [follow, setFollow] = useState(true);
  const [data, setData] = useState<LogQueryData | null>(null);
  const [stats, setStats] = useState<LogStatsData | null>(null);
  const [files, setFiles] = useState<RawFilesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadRecords = useCallback(async (current: Filters, source: "live" | "history", currentPage: number) => {
    const id = ++requestId.current;
    try {
      const result = await adminRequest<LogQueryData>(`/api/logs?${buildQuery(current, source, currentPage)}`);
      if (!mounted.current || id !== requestId.current) return;
      setData(result);
      setLoadError("");
    } catch (error) {
      if (!mounted.current || id !== requestId.current) return;
      setLoadError(describeError(error, "日志读取失败"));
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }, []);

  /* 实时跟随: 每 5 秒拉取环形缓冲; 暂停或切到历史视图时按页查询 */
  useEffect(() => {
    setLoading(true);
    void loadRecords(applied, follow ? "live" : "history", follow ? 1 : page);
    if (!follow) return;
    const timer = setInterval(() => { void loadRecords(applied, "live", 1); }, 5000);
    return () => clearInterval(timer);
  }, [applied, follow, page, loadRecords]);

  const loadStats = useCallback(async () => {
    try {
      const result = await adminRequest<LogStatsData>("/api/logs/stats");
      if (mounted.current) setStats(result);
    } catch {
      /* 统计失败不影响列表展示 */
    }
  }, []);

  useEffect(() => { void loadStats(); }, [loadStats]);

  const loadFiles = useCallback(async () => {
    if (!developer) return;
    try {
      const result = await adminRequest<RawFilesData>("/api/dev/logs/files");
      if (mounted.current) setFiles(result);
    } catch (error) {
      setNotice({ message: describeError(error, "原始文件列表读取失败"), kind: "error" });
    }
  }, [developer]);

  useEffect(() => { void loadFiles(); }, [loadFiles]);

  function apply(next: Filters) {
    if (next.from && next.to && new Date(next.from).getTime() > new Date(next.to).getTime()) {
      setNotice({ message: "起始时间不能晚于结束时间", kind: "error" });
      return;
    }
    setPage(1);
    setApplied(next);
  }

  function selectScope(scope: LogScope | "all") {
    const next = { ...filters, scope };
    setFilters(next);
    apply(next);
  }

  async function exportLogs() {
    setBusy("export");
    try {
      const response = await fetch(`/api/logs/export?${buildQuery(applied, "history", 1)}`, { credentials: "same-origin", cache: "no-store" });
      const filename = await downloadResponse(response, "logs.jsonl");
      setNotice({ message: "已导出当前筛选范围: " + filename, kind: "success" });
    } catch (error) {
      setNotice({ message: describeError(error, "导出未完成"), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function downloadFile(name: string) {
    setBusy(name);
    try {
      const response = await fetch(`/api/dev/logs/files/${encodeURIComponent(name)}`, { credentials: "same-origin", cache: "no-store" });
      await downloadResponse(response, name);
      setNotice({ message: "已开始下载 " + name, kind: "success" });
    } catch (error) {
      setNotice({ message: describeError(error, "下载未完成"), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function pruneFiles() {
    setBusy("prune");
    try {
      const result = await adminRequest<{ removed: string[]; remaining: number }>("/api/dev/logs/prune", { method: "POST" });
      setNotice({ message: `已清理 ${result.removed.length} 个文件, 当前保留 ${result.remaining} 个`, kind: "success" });
      await loadFiles();
      await loadStats();
    } catch (error) {
      setNotice({ message: describeError(error, "清理未完成"), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  const items = data?.items ?? [];
  const totalText = data ? (data.exact ? String(data.total) : data.total + "+") : "-";

  return (
    <div className="admin-stack">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SYSTEM LOGS</p>
          <h1>分级日志</h1>
          <p className="muted">
            当前身份: {ROLE_LABELS[viewer.role]} · 可见层级 {scopes.map(scope => SCOPE_LABELS[scope]).join(" / ")}
          </p>
        </div>
        <div className="admin-actions">
          {developer && <Link className="button secondary" href="/admin/system"><Icon name="shield" size={16} />系统运维</Link>}
          <button type="button" className="button secondary" onClick={() => void loadStats()}>刷新统计</button>
        </div>
      </div>

      <div className="stats-row">
        {scopes.map(scope => (
          <div className="stat-card" key={scope}>
            <span>{SCOPE_LABELS[scope]}</span>
            <strong>{stats ? stats.byScope[scope] ?? 0 : "-"}</strong>
            <small className="admin-sub">{SCOPE_HINTS[scope]}</small>
          </div>
        ))}
        {developer && (
          <div className="stat-card">
            <span>日志文件</span>
            <strong>{stats?.files ? stats.files.files : "-"}</strong>
            <small className="admin-sub">{stats?.files ? formatBytes(stats.files.bytes) + " · 保留 " + stats.retention.days + " 天 / " + stats.retention.maxFiles + " 个文件" : "目录占用读取中"}</small>
          </div>
        )}
      </div>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>日志检索</h2>
            <p>
              可见层级 {scopes.map(scope => SCOPE_LABELS[scope]).join(" / ")} · 当前筛选 {applied.scope === "all" ? "全部可见层级" : SCOPE_LABELS[applied.scope]}
              {follow ? " · 实时跟随中" : " · 已暂停"}
              {data ? ` · 第 ${data.page} 页 · 共 ${totalText} 条` : ""}
              {data?.degraded ? " · 落盘已降级为控制台与内存缓冲" : ""}
            </p>
          </div>
          <div className="admin-actions">
            <button type="button" className={`button ${follow ? "primary" : "secondary"}`} onClick={() => { setFollow(!follow); setPage(1); }} aria-pressed={follow}>
              <Icon name={follow ? "clock" : "refresh"} size={15} />{follow ? "实时跟随中" : "已暂停"}
            </button>
            {viewer.role !== "reviewer" && (
              <button type="button" className="button secondary" disabled={busy === "export" || items.length === 0} onClick={() => void exportLogs()}>
                <Icon name="file" size={15} />{busy === "export" ? "导出中" : "导出 JSONL"}
              </button>
            )}
          </div>
        </div>

        <div className="my-task-tabs" aria-label="日志层级">
          <button type="button" className={applied.scope === "all" ? "active" : ""} aria-pressed={applied.scope === "all"} onClick={() => selectScope("all")}>全部可见</button>
          {scopes.map(scope => (
            <button key={scope} type="button" className={applied.scope === scope ? "active" : ""} aria-pressed={applied.scope === scope} onClick={() => selectScope(scope)}>{SCOPE_LABELS[scope]}</button>
          ))}
        </div>

        <div className="admin-toolbar">
          <label className="admin-field">
            <span>级别</span>
            <select value={filters.level} onChange={event => setFilters({ ...filters, level: event.target.value as Filters["level"] })}>
              <option value="all">全部级别</option>
              {LOG_LEVELS.map(level => <option key={level} value={level}>{LEVEL_LABELS[level]}</option>)}
            </select>
          </label>
          <label className="admin-field">
            <span>起始时间</span>
            <input type="datetime-local" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} />
          </label>
          <label className="admin-field">
            <span>结束时间</span>
            <input type="datetime-local" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} />
          </label>
          <label className="admin-field wide">
            <span>关键字</span>
            <input type="search" value={filters.keyword} placeholder="消息, 事件名, 请求编号" onChange={event => setFilters({ ...filters, keyword: event.target.value })} />
          </label>
          <label className="admin-field">
            <span>操作者</span>
            <input type="search" value={filters.actorId} placeholder="学号或角色" onChange={event => setFilters({ ...filters, actorId: event.target.value })} />
          </label>
          <label className="admin-field">
            <span>路由</span>
            <input type="search" value={filters.path} placeholder="/api/tasks" onChange={event => setFilters({ ...filters, path: event.target.value })} />
          </label>
          <label className="admin-field">
            <span>每页条数</span>
            <select value={filters.pageSize} onChange={event => setFilters({ ...filters, pageSize: Number(event.target.value) })}>
              {PAGE_SIZES.map(size => <option key={size} value={size}>{size} 条</option>)}
            </select>
          </label>
          <button type="button" className="button primary" onClick={() => apply({ ...filters })}>查询</button>
          <button type="button" className="button secondary" onClick={() => { const next = initialFilters(); setFilters(next); apply(next); }}>重置筛选</button>
        </div>

        {loadError && <p className="admin-error" role="alert"><Icon name="info" size={16} />{loadError}</p>}

        <div className="admin-table-wrap">
          {loading && !data ? (
            <p className="admin-empty">正在读取日志...</p>
          ) : items.length === 0 ? (
            <p className="admin-empty">当前筛选条件下没有日志</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">层级</th>
                  <th scope="col">级别</th>
                  <th scope="col">事件</th>
                  <th scope="col">操作者</th>
                  <th scope="col">路由</th>
                  <th scope="col">状态</th>
                  <th scope="col">耗时</th>
                  <th scope="col">消息</th>
                </tr>
              </thead>
              <tbody>
                {items.map((record, index) => {
                  const key = `${record.ts}|${record.requestId ?? ""}|${record.event}|${index}`;
                  const open = expanded === key;
                  return (
                    <Fragment key={key}>
                      <tr
                        onClick={() => setExpanded(open ? null : key)}
                        onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExpanded(open ? null : key); } }}
                        tabIndex={0}
                        aria-expanded={open}
                        style={{ cursor: "pointer" }}
                      >
                        <td className={styles.mono}>{formatDateTime(record.ts)}</td>
                        <td><span className={styles.scopeTag}>{SCOPE_LABELS[record.scope] ?? record.scope}</span></td>
                        <td><span className={`${styles.level} ${levelClass(record.level)}`}>{LEVEL_LABELS[record.level] ?? record.level}</span></td>
                        <td className={styles.mono}>{record.event}</td>
                        <td className={styles.mono}>{record.actorId ?? "-"}{record.actorRole ? ` / ${record.actorRole}` : ""}</td>
                        <td className={`${styles.mono} ${styles.wrapText}`}>{record.path ?? "-"}</td>
                        <td>{record.status ?? "-"}</td>
                        <td>{typeof record.durationMs === "number" ? record.durationMs + " ms" : "-"}</td>
                        <td className={styles.wrapText}>{record.msg ?? "-"}</td>
                      </tr>
                      {open && (
                        <tr>
                          <td className={styles.detailCell} colSpan={9}>
                            <div className={styles.detail}>
                              <div className={styles.detailGrid}>
                                <div><b>请求编号</b>{record.requestId ?? "-"}</div>
                                <div><b>方法</b>{record.method ?? "-"}</div>
                                <div><b>路径</b>{record.path ?? "-"}</div>
                                <div><b>状态码</b>{record.status ?? "-"}</div>
                                <div><b>耗时</b>{typeof record.durationMs === "number" ? record.durationMs + " ms" : "-"}</div>
                                <div><b>操作者</b>{record.actorId ?? "-"}{record.actorRole ? ` / ${record.actorRole}` : ""}</div>
                                <div><b>层级</b>{SCOPE_LABELS[record.scope] ?? record.scope}</div>
                                <div><b>级别</b>{LEVEL_LABELS[record.level] ?? record.level}</div>
                                <div><b>事件</b>{record.event}</div>
                              </div>
                              {record.error && (
                                <>
                                  <p className="admin-hint">{record.error.name}: {record.error.message}</p>
                                  {record.error.stack && <pre className={styles.stack}>{record.error.stack}</pre>}
                                </>
                              )}
                              <pre className={styles.stack}>{JSON.stringify(record, null, 2)}</pre>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {!follow && (
          <div className="admin-pagination">
            <span>第 {data?.page ?? page} 页 · 共 {totalText} 条</span>
            <div className="admin-pagination-actions">
              <button type="button" className="button secondary" disabled={page <= 1 || loading} onClick={() => setPage(Math.max(page - 1, 1))}>上一页</button>
              <button type="button" className="button secondary" disabled={!data?.hasMore || loading} onClick={() => setPage(page + 1)}>下一页</button>
            </div>
          </div>
        )}
      </section>

      {developer && (
        <section className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2>原始日志文件</h2>
              <p>
                {files ? `目录 ${files.dir} · ${files.count} 个文件 · ${formatBytes(files.bytes)} · 保留 ${files.retention.days} 天或 ${files.retention.maxFiles} 个文件` : "读取中"}
              </p>
            </div>
            <div className="admin-actions">
              <button type="button" className="button secondary" onClick={() => void loadFiles()}>刷新列表</button>
              <ConfirmButton className="button danger" confirmText="再次点击确认清理" disabled={busy === "prune"} onConfirm={() => void pruneFiles()}>按保留策略清理</ConfirmButton>
            </div>
          </div>
          {!files || files.files.length === 0 ? (
            <p className="admin-empty">暂时没有日志文件, 首次写入后自动创建</p>
          ) : (
            <div className={styles.fileList}>
              {files.files.map(file => (
                <div className={styles.fileRow} key={file.name}>
                  <span className={styles.fileName}>{file.name}</span>
                  <span className={styles.fileMeta}>
                    <span>{formatBytes(file.bytes)}</span>
                    <span>{formatDateTime(file.modifiedAt)}</span>
                  </span>
                  <button type="button" className="button secondary" disabled={busy === file.name} onClick={() => void downloadFile(file.name)}>{busy === file.name ? "下载中" : "下载"}</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <AdminNotice notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}
