import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { createTask } from "@/lib/server/tasks-service";
import { queryTasks } from "@/lib/server/tasks/query";
import type { TaskDraft } from "@/lib/tasks";

/* 任务列表与发布。GET 由查询服务承载,POST 沿用公共发布服务。作者: XiKeOx / 蒋云龙(jyl) */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const scope = new URL(request.url).searchParams.get("scope");
    return ok(await queryTasks(scope, user));
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const draft = await readJson<TaskDraft>(request);
    return ok(await createTask(draft, user), 201);
  });
}
