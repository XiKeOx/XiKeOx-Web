import { ok, readJson, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { createUserAccount, type CreateUserInput } from "@/lib/server/users-service";

/* 开发者创建账号: 角色仅限普通用户, 审核员与管理员, 临时密码强制首次改密。作者: XiKeOx */
export async function POST(request: Request) {
  return serve(async () => {
    const actor = await requireDeveloper();
    const body = await readJson<CreateUserInput>(request);
    const response = ok(await createUserAccount(actor, body), 201);
    response.headers.set("Cache-Control", "no-store");
    return response;
  });
}
