/* 应用启动钩子: 服务进程启动时拉起嵌入式数据库, 应用迁移并确保开发者技术身份存在。作者: XiKeOx */

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const db = await import("@/lib/server/db");
  await db.startDatabase();
  const seed = await import("@/lib/server/developer-seed");
  await seed.seedDeveloper();
  const expiry = await import("@/lib/server/tasks/expiry");
  expiry.startExpirySweeper();
  db.registerStopHooks();
}
