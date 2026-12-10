import { updateRejectedTask } from "../tasks-service";
import type { Task, TaskDraft, User } from "../../tasks";
import { validateTaskId } from "./validation";

/* 被驳回求助的修改与重新提交入口。作者: XiKeOx
   载荷与发布一致, 权限, 状态与校验结论全部在服务层事务内复核。 */

export async function resubmitTaskById(id: string, draft: TaskDraft, user: User): Promise<Task> {
  return updateRejectedTask(validateTaskId(id), draft, user);
}
