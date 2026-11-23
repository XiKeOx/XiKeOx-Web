import { listTasks as listTasksFromService, getTaskView } from "../tasks-service";
import type { Task, User } from "../../tasks";
import { parseListScope, validateTaskId } from "./validation";

/* 任务查询服务: 列表与详情入口。作者: 蒋云龙(jyl)
   公共数据访问仍在 tasks-service,本层负责参数校验和契约对齐。 */

export type TaskListScope = "market" | "mine";

export async function queryTasks(scopeValue: string | null, user: User): Promise<Task[]> {
  const scope: TaskListScope = parseListScope(scopeValue);
  return listTasksFromService(scope, user);
}

export async function queryTaskById(id: string, user: User): Promise<Task> {
  return getTaskView(validateTaskId(id), user);
}
