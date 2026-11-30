import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { listUsers } from "@/lib/server/users-service";

/* 管理端账号列表: 分页, 关键字, 角色与状态筛选, 权限判定见服务层。作者: XiKeOx */
export async function GET(request: Request) {
  return serve(async () => {
    const actor = await requireAdmin();
    const params = new URL(request.url).searchParams;
    return ok(await listUsers(actor, {
      keyword: params.get("keyword"),
      role: params.get("role"),
      status: params.get("status"),
      page: params.get("page"),
      pageSize: params.get("pageSize"),
    }));
  });
}
