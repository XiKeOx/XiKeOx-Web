import { ApiError } from "../api";
import { claimTask as claimTaskInService } from "../tasks-service";
import type { Task, User } from "../../tasks";
import { validateTaskId } from "./validation";

/* 接单服务: 入口校验 + 服务端接单条件复核。作者: 蒋云龙(jyl)
   重复接单防护由 tasks-service 的单条原子 UPDATE 保证,本层不信任前端传入的状态。 */

export async function claimTaskById(id: string, user: User): Promise<Task> {
  const taskId = validateTaskId(id);
  if (!user.verified) throw new ApiError(403, "账号尚未认证，暂时不能执行此操作");
  if (user.role !== "runner") throw new ApiError(403, "仅跑腿员可以接单");

  const claimed = await claimTaskInService(taskId, user);
  /* 后置条件: 接单成功后任务必须归当前用户且进入「已接单」。
     若服务层原子更新漏掉状态字段,这里会拦住错误结果而不是把它返回给前端。 */
  if (claimed.taker_id !== user.user_id || claimed.status !== "已接单") {
    throw new ApiError(409, "接单结果未落库，请刷新后重试");
  }
  return claimed;
}
