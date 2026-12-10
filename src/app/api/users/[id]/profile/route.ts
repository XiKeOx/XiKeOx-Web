import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { getPublicProfile } from "@/lib/server/profile-service";

/* 用户公开主页接口: 登录后可按账号编号读取昵称, 求助统计与互评结果, 不返回学号以外的隐私字段。作者: XiKeOx */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const viewer = await requireActiveUser();
    return ok(await getPublicProfile(id, viewer));
  });
}
