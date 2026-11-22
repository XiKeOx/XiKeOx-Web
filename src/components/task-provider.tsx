"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { API_MODE, isParticipant, validateProof, type Task, type TaskAction, type TaskDraft, type User } from "@/lib/tasks";
import { ApiError, createApiTask, loadApiSnapshot, updateApiTask } from "@/lib/client/tasks-api";
import { createDemoTask, currentDemoUser, DEMO_ACTOR_KEY, DEMO_STORAGE_KEY, DEMO_USERS, demoSnapshot, proofToDataUrl, resetDemo, updateDemoTask } from "@/lib/client/demo";

type Toast = { message: string; kind: "success" | "error" };
type ContextValue = {
  user: User | null; tasks: Task[]; loading: boolean; refreshing: boolean; error: string; pending: string;
  toast: Toast | null; dismissToast: () => void; notify: (message: string, kind?: Toast["kind"]) => void;
  refresh: () => Promise<void>; switchUser: (id: string) => void; reset: () => void;
  create: (draft: TaskDraft) => Promise<Task | null>;
  act: (id: string, action: TaskAction, payload?: string | File) => Promise<boolean>;
};
const TaskContext = createContext<ContextValue | null>(null);

export function TaskProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const sequence = useRef(0);
  const mutation = useRef(false);
  const invalidate = useCallback(() => { ++sequence.current; }, []);
  const notify = useCallback((message: string, kind: Toast["kind"] = "success") => setToast({ message, kind }), []);

  const refresh = useCallback(async () => {
    const version = ++sequence.current;
    setRefreshing(true);
    try {
      const snapshot = await Promise.resolve().then(() => {
        if (API_MODE === "api") return loadApiSnapshot();
        const actor = currentDemoUser(); return { user: actor, tasks: demoSnapshot(actor) };
      });
      if (version !== sequence.current) return;
      setUser(snapshot.user); setTasks(snapshot.tasks); setError("");
    } catch (failure) {
      if (version !== sequence.current) return;
      setTasks([]); setUser(null); setError(failure instanceof Error ? failure.message : "无法载入任务，请重试");
    } finally {
      if (version === sequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => { if (!disposed) void refresh(); });
    const onStorage = (event: StorageEvent) => { if (!event.key || [DEMO_STORAGE_KEY, DEMO_ACTOR_KEY].includes(event.key)) void refresh(); };
    if (API_MODE === "demo") window.addEventListener("storage", onStorage);
    return () => { disposed = true; invalidate(); window.removeEventListener("storage", onStorage); };
  }, [refresh, invalidate]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), toast.kind === "error" ? 9000 : 4500);
    return () => clearTimeout(timeout);
  }, [toast]);

  function switchUser(id: string) {
    if (API_MODE !== "demo" || mutation.current || !DEMO_USERS.some(actor => actor.user_id === id)) return;
    try { localStorage.setItem(DEMO_ACTOR_KEY, id); setTasks([]); setLoading(true); void refresh(); }
    catch { notify("无法切换演示身份，请检查浏览器存储设置", "error"); }
  }

  function reset() {
    if (API_MODE !== "demo" || mutation.current) return;
    try { resetDemo(); void refresh(); notify("已恢复演示任务，之前的本地演示记录已清除"); }
    catch (failure) { notify(failure instanceof Error ? failure.message : "无法重置演示数据", "error"); }
  }

  async function create(draft: TaskDraft) {
    if (mutation.current || !user) return null;
    mutation.current = true; setPending("create");
    try {
      const task = await Promise.resolve().then(() => API_MODE === "demo" ? createDemoTask(draft, user) : createApiTask(draft));
      setTasks(previous => [task, ...previous.filter(item => item.order_id !== task.order_id)]);
      notify(API_MODE === "demo" ? "演示任务已发布，数据仅保存在此浏览器" : "任务已发布"); return task;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "发布未完成，请重试", "error");
      if (failure instanceof ApiError && failure.status === 401) { setUser(null); setTasks([]); setError(failure.message); }
      return null;
    } finally { mutation.current = false; setPending(""); }
  }

  async function act(id: string, action: TaskAction, payload?: string | File) {
    if (mutation.current || !user) return false;
    mutation.current = true; setPending(id);
    try {
      if (action === "deliver") { const invalid = validateProof(payload instanceof File ? payload : undefined); if (invalid) throw new Error(invalid); }
      const demoPayload = API_MODE === "demo" && payload instanceof File ? await proofToDataUrl(payload) : payload;
      const task = await Promise.resolve().then(() => API_MODE === "demo" ? updateDemoTask(id, action, user, typeof demoPayload === "string" ? demoPayload : undefined) : updateApiTask(id, action, payload));
      setTasks(previous => [task, ...previous.filter(item => item.order_id !== id)].filter(item => item.status === "待接单" || isParticipant(item, user)));
      const messages: Record<TaskAction, string> = { claim: "接单成功，可在“我的任务”中跟进", start: "进度已更新为进行中", deliver: "凭证已提交，等待发布者确认", confirm: "任务已完成，跑腿费请线下当面结算", cancel: "任务已取消" };
      notify(`${API_MODE === "demo" ? "演示：" : ""}${messages[action]}`); return true;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "操作未完成，请重试", "error");
      if (failure instanceof ApiError && failure.status === 401) { setUser(null); setTasks([]); setError(failure.message); }
      else if (failure instanceof ApiError && failure.status === 409) void refresh();
      return false;
    } finally { mutation.current = false; setPending(""); }
  }

  return <TaskContext.Provider value={{ user, tasks, loading, refreshing, error, pending, toast, dismissToast: () => setToast(null), notify, refresh, switchUser, reset, create, act }}>{children}</TaskContext.Provider>;
}

export function useTasks() {
  const context = useContext(TaskContext);
  if (!context) throw new Error("任务页面必须位于TaskProvider中");
  return context;
}
