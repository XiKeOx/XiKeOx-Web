"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { canUseBusiness } from "@/lib/roles";
import { isParticipant, validateProof, type Task, type TaskAction, type TaskDraft, type User } from "@/lib/tasks";
import { ApiError, createApiTask, getCurrentUser, loadTaskLists, resubmitApiTask, updateApiTask } from "@/lib/client/tasks-api";
import { createDemoTask, currentDemoUser, DEMO_ACTOR_KEY, DEMO_STORAGE_KEY, DEMO_USERS, demoSnapshot, proofToDataUrl, resetDemo, resubmitDemoTask, updateDemoTask } from "@/lib/client/demo";

/* 求助数据上下文: 正式页面固定使用真实接口与账号体系, 演示页面传入 mode="demo" 使用浏览器本地数据。
   mode 与 base 一并下发, 组件据此拼接站内链接, 避免演示页面跳回正式路由。作者: XiKeOx */

export type TaskMode = "api" | "demo";

type Toast = { message: string; kind: "success" | "error" };
type ContextValue = {
  mode: TaskMode; base: string;
  user: User | null; tasks: Task[]; loading: boolean; refreshing: boolean; error: string; authRequired: boolean; pending: string;
  toast: Toast | null; dismissToast: () => void; notify: (message: string, kind?: Toast["kind"]) => void;
  refresh: () => Promise<void>; switchUser: (id: string) => void; reset: () => void;
  create: (draft: TaskDraft) => Promise<Task | null>;
  resubmit: (id: string, draft: TaskDraft) => Promise<Task | null>;
  act: (id: string, action: TaskAction, payload?: string | File) => Promise<boolean>;
};
const TaskContext = createContext<ContextValue | null>(null);

export function TaskProvider({ children, mode = "api" }: { children: ReactNode; mode?: TaskMode }) {
  const base = mode === "demo" ? "/demo" : "";
  const [user, setUser] = useState<User | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const [pending, setPending] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const sequence = useRef(0);
  const mutation = useRef(false);
  const invalidate = useCallback(() => { ++sequence.current; }, []);
  const notify = useCallback((message: string, kind: Toast["kind"] = "success") => setToast({ message, kind }), []);

  /* 登录态失效: 清空账号与求助, 由正式页面外壳渲染登录引导 */
  function expired(failure: unknown) {
    if (!(failure instanceof ApiError) || failure.status !== 401) return false;
    setUser(null); setTasks([]); setError(""); setAuthRequired(true);
    return true;
  }

  const refresh = useCallback(async () => {
    const version = ++sequence.current;
    setRefreshing(true);
    try {
      if (mode === "api") {
        const current = await getCurrentUser();
        if (version !== sequence.current) return;
        setUser(current);
        /* 员工角色与停用账号不加载业务列表, 页面只展示账号状态说明 */
        const allowed = canUseBusiness(current.role) && current.status === "active";
        const list = allowed ? await loadTaskLists() : [];
        if (version !== sequence.current) return;
        setTasks(list);
      } else {
        const actor = currentDemoUser();
        const list = demoSnapshot(actor);
        if (version !== sequence.current) return;
        setUser(actor); setTasks(list);
      }
      setError(""); setAuthRequired(false);
    } catch (failure) {
      if (version !== sequence.current) return;
      if (!expired(failure)) { setTasks([]); setError(failure instanceof Error ? failure.message : "无法载入求助，请重试"); }
    } finally {
      if (version === sequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [mode]);

  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => { if (!disposed) void refresh(); });
    const onStorage = (event: StorageEvent) => {
      if (mode === "demo" && (!event.key || [DEMO_STORAGE_KEY, DEMO_ACTOR_KEY].includes(event.key))) void refresh();
    };
    if (mode === "demo") window.addEventListener("storage", onStorage);
    return () => { disposed = true; invalidate(); window.removeEventListener("storage", onStorage); };
  }, [refresh, invalidate, mode]);

  /* 正式页面保持轻量轮询: 仅在标签页可见时刷新, 有提交进行中时跳过 */
  useEffect(() => {
    if (mode !== "api") return;
    const tick = () => { if (document.visibilityState === "visible" && !mutation.current) void refresh(); };
    const timer = window.setInterval(tick, 60000);
    const onVisible = () => { if (document.visibilityState === "visible" && !mutation.current) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", onVisible); };
  }, [refresh, mode]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), toast.kind === "error" ? 9000 : 4500);
    return () => clearTimeout(timeout);
  }, [toast]);

  function switchUser(id: string) {
    if (mode !== "demo" || mutation.current || !DEMO_USERS.some(actor => actor.user_id === id)) return;
    try { localStorage.setItem(DEMO_ACTOR_KEY, id); setTasks([]); setLoading(true); void refresh(); }
    catch { notify("无法切换演示身份，请检查浏览器存储设置", "error"); }
  }

  function reset() {
    if (mode !== "demo" || mutation.current) return;
    try { resetDemo(); void refresh(); notify("已恢复演示求助，之前的本地演示记录已清除"); }
    catch (failure) { notify(failure instanceof Error ? failure.message : "无法重置演示数据", "error"); }
  }

  async function create(draft: TaskDraft) {
    if (mutation.current || !user) return null;
    mutation.current = true; setPending("create");
    try {
      const task = await Promise.resolve().then(() => mode === "demo" ? createDemoTask(draft, user) : createApiTask(draft));
      setTasks(previous => [task, ...previous.filter(item => item.order_id !== task.order_id)]);
      notify(mode === "demo" ? "演示求助已发布，已自动通过审核" : "求助已提交，等待审核通过后进入求助大厅");
      return task;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "发布未完成，请重试", "error");
      expired(failure);
      return null;
    } finally { mutation.current = false; setPending(""); }
  }

  async function resubmit(id: string, draft: TaskDraft) {
    if (mutation.current || !user) return null;
    mutation.current = true; setPending(id);
    try {
      const task = await Promise.resolve().then(() => mode === "demo" ? resubmitDemoTask(id, draft, user) : resubmitApiTask(id, draft));
      setTasks(previous => [task, ...previous.filter(item => item.order_id !== id)]);
      notify(mode === "demo" ? "演示求助已保存，已自动通过审核" : "求助已保存，等待审核");
      return task;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "重新提交未完成，请重试", "error");
      if (!expired(failure) && failure instanceof ApiError && failure.status === 409) void refresh();
      return null;
    } finally { mutation.current = false; setPending(""); }
  }

  async function act(id: string, action: TaskAction, payload?: string | File) {
    if (mutation.current || !user) return false;
    mutation.current = true; setPending(id);
    try {
      if (action === "deliver") { const invalid = validateProof(payload instanceof File ? payload : undefined); if (invalid) throw new Error(invalid); }
      const demoPayload = mode === "demo" && payload instanceof File ? await proofToDataUrl(payload) : payload;
      const task = await Promise.resolve().then(() => mode === "demo" ? updateDemoTask(id, action, user, typeof demoPayload === "string" ? demoPayload : undefined) : updateApiTask(id, action, payload));
      setTasks(previous => [task, ...previous.filter(item => item.order_id !== id)].filter(item => item.status === "待接单" || isParticipant(item, user)));
      const messages: Record<TaskAction, string> = { claim: "接单成功，可在“我的求助”中跟进", start: "进度已更新为进行中", deliver: "凭证已提交，等待发布者确认", confirm: "求助已完成，跑腿费请线下当面结算", cancel: "求助已取消" };
      notify(`${mode === "demo" ? "演示：" : ""}${messages[action]}`); return true;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "操作未完成，请重试", "error");
      if (!expired(failure) && failure instanceof ApiError && failure.status === 409) void refresh();
      return false;
    } finally { mutation.current = false; setPending(""); }
  }

  return <TaskContext.Provider value={{ mode, base, user, tasks, loading, refreshing, error, authRequired, pending, toast, dismissToast: () => setToast(null), notify, refresh, switchUser, reset, create, resubmit, act }}>{children}</TaskContext.Provider>;
}

export function useTasks() {
  const context = useContext(TaskContext);
  if (!context) throw new Error("求助页面必须位于TaskProvider中");
  return context;
}
