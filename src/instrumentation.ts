/* 应用启动钩子: 服务进程启动时拉起嵌入式数据库, 应用迁移并引导开发者账号, 进程退出时一并停止。作者: XiKeOx */

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const db = await import("@/lib/server/db");
  await db.startDatabase();
  const bootstrap = await import("@/lib/server/bootstrap");
  await bootstrap.bootstrapDeveloper();
  const expiry = await import("@/lib/server/tasks/expiry");
  expiry.startExpirySweeper();
  db.registerStopHooks();
}
