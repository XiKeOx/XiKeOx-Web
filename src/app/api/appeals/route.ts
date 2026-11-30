import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { createAppealTicket, listMyTickets, type TicketCreateInput } from "@/lib/server/ticket-service";

/* 账号申诉: 停用账号仍可登录, 受限会话只能在这里提交申诉并查看本人申诉工单。作者: XiKeOx */

export async function GET() {
  return serve(async () => {
    const user = await requireUser();
    return ok(await listMyTickets(user, { type: "appeal" }));
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const input = await readJson<TicketCreateInput>(request);
    return ok(await createAppealTicket(input, user), 201);
  });
}
