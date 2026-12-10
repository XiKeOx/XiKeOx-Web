import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { adminTasks } from "@/lib/server/tasks/admin";

/* 管理端求助列表: 仅管理员与开发者, 支持状态与关键字筛选, 按创建时间倒序分页。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const actor = await requireAdmin();
    return ok(await adminTasks(new URL(request.url).searchParams, actor));
  });
}
