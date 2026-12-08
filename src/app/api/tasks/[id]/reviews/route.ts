import { ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser, requireUser } from "@/lib/server/authz";
import { createTaskReview, listTaskReviews, type ReviewInput } from "@/lib/server/task-review-service";

/* 任务互评接口: 参与方与处理角色可读, 已完成任务的参与方各可提交一次。作者: XiKeOx */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    return ok(await listTaskReviews(id, user));
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    const input = await readJson<ReviewInput>(request);
    return ok(await createTaskReview(id, input, user), 201);
  });
}
