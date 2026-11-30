import { ok, readJson, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { createDeveloperTicket, type TicketDevCreateInput } from "@/lib/server/ticket-service";

/* 开发者代建工单: 可指定提交人与任意类型, 不受同一对象唯一限制, 必须填写代建原因并写审计。作者: XiKeOx */

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    const input = await readJson<TicketDevCreateInput>(request);
    return ok(await createDeveloperTicket(input, user), 201);
  });
}
