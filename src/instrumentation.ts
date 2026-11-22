/* 应用启动钩子: 服务进程启动时拉起嵌入式数据库并应用表结构,进程退出时一并停止。作者: XiKeOx */

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const db = await import("@/lib/server/db");
  await db.startDatabase();
  db.registerStopHooks();
}
