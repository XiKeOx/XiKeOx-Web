import { ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { createTask } from "@/lib/server/tasks-service";
import { queryTasks } from "@/lib/server/tasks/query";
import type { TaskDraft } from "@/lib/tasks";

/* 求助列表与发布: GET 由查询服务承载, POST 发布后进入待审核。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireActiveUser();
    const scope = new URL(request.url).searchParams.get("scope");
    return ok(await queryTasks(scope, user));
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireActiveUser();
    const draft = await readJson<TaskDraft>(request);
    return ok(await createTask(draft, user), 201);
  });
}
