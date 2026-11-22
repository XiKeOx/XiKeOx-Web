import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { createTask, listTasks } from "@/lib/server/tasks-service";
import type { TaskDraft } from "@/lib/tasks";

/* 任务列表与发布。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const scope = new URL(request.url).searchParams.get("scope");
    if (scope !== "market" && scope !== "mine") throw new ApiError(400, "scope 仅支持 market 或 mine");
    return ok(await listTasks(scope, user));
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const draft = await readJson<TaskDraft>(request);
    return ok(await createTask(draft, user), 201);
  });
}
