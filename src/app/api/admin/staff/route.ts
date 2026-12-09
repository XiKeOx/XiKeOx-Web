import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { listStaffCandidates } from "@/lib/server/users-service";

/* 处理人候选接口: 工单转派只从在用的员工角色中选择, 规模较大时不依赖前端截断列表。作者: XiKeOx */
export async function GET() {
  return serve(async () => {
    const actor = await requireAdmin();
    return ok(await listStaffCandidates(actor));
  });
}
