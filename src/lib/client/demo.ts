import { CAMPUS_LOCATIONS, canAct, canPublishTask, isParticipant, isTask, validateDraft, type Task, type TaskAction, type TaskDraft, type TaskStatus, type TaskType, type User } from "../tasks";

/* 演示数据: 两个身份均为普通用户, 均可发布与接单; 求助额外保存审核结论, 与服务层的可选字段一致 */
type DemoTask = Task & { review_note?: string };

export const DEMO_USERS: User[] = [
  { user_id: "demo-publisher", display_name: "林同学", role: "user", status: "active", verified: true, must_change_password: false },
  { user_id: "demo-runner", display_name: "周同学", role: "user", status: "active", verified: true, must_change_password: false },
];
export const DEMO_STORAGE_KEY = "xikeox.frontend-demo.v1";
export const DEMO_ACTOR_KEY = "xikeox.frontend-actor.v1";
type DemoState = { version: 1; tasks: DemoTask[] };

/* 演示姓名按发布者编号取值, 保证演示求助里的发布者名称统一 */
const DEMO_NAMES: Record<string, string> = { "demo-publisher": "林同学", "demo-runner": "周同学", "demo-other-a": "许同学", "demo-other-b": "陈同学", "demo-other-c": "顾同学", "demo-other-d": "吴同学", "demo-other-e": "陆同学", "demo-other-f": "许同学" };

type SeedRow = [string, TaskType, number, number, string, string, TaskStatus, string, string | null, string?];

function makeSeed(): DemoState {
  const now = Date.now();
  const rows: SeedRow[] = [
    ["帮忙取一件快递，送到公寓楼下", "代取", 5, 60, "校园快递服务站", "学生公寓1栋", "待接单", "demo-other-a", null],
    ["去图书馆还两本书", "代送", 6, 90, "学生公寓2栋", "图书馆", "待接单", "demo-publisher", null],
    ["顺路带一份食堂晚餐", "代买", 4, 45, "第一食堂", "学生公寓3栋", "待接单", "demo-other-b", null],
    ["把资料送到第二教学楼", "代送", 8, 120, "第一教学楼", "第二教学楼", "待接单", "demo-other-c", null],
    ["代取一件小包裹，不重", "代取", 3, 150, "校园快递服务站", "学生公寓2栋", "待接单", "demo-other-d", null],
    ["带一本练习本到活动中心", "代买", 5, 180, "第一教学楼", "大学生活动中心", "待接单", "demo-other-e", null],
    ["帮忙送一份打印好的讲义", "代送", 4, 100, "第二教学楼", "图书馆", "待接单", "demo-publisher", null],
    ["代取一个快递纸箱", "代取", 5, 95, "校园快递服务站", "学生公寓3栋", "已驳回", "demo-runner", null, "取件地点与送达地点距离过近，请补充物品说明后再提交。"],
    ["取回遗落在教室的笔记本", "代取", 6, 80, "第二教学楼", "学生公寓1栋", "已接单", "demo-publisher", "demo-runner"],
    ["送一份打印资料到图书馆", "代送", 5, 110, "第一教学楼", "图书馆", "进行中", "demo-other-f", "demo-runner"],
    ["帮忙把雨伞带到公寓", "代送", 4, 130, "大学生活动中心", "学生公寓1栋", "已完成", "demo-publisher", "demo-runner"],
  ];
  return {
    version: 1,
    tasks: rows.map((row, i) => ({
      order_id: `XKO-DEMO-${String(i + 1).padStart(3, "0")}`,
      title: row[0],
      order_type: row[1],
      fee: row[2],
      expect_time: new Date(now + row[3] * 60000).toISOString(),
      pickup_location: row[4],
      delivery_location: row[5],
      status: row[6],
      publisher_id: row[7],
      publisher_name: DEMO_NAMES[row[7]] || "演示同学",
      taker_id: row[8],
      taker_name: row[8] ? DEMO_NAMES[row[8]] || "演示同学" : null,
      item_note: "这是虚构的演示求助，请勿用于真实配送。交接时核对物品与地点。",
      review_note: row[9],
      created_at: new Date(now - (i + 1) * 120000).toISOString(),
      updated_at: new Date(now - 60000).toISOString(),
    })),
  };
}

export function saveDemo(state: DemoState) {
  try { localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state)); }
  catch { throw new Error("浏览器无法保存演示数据，可能存储空间不足或被禁用。请先移除过大的凭证图片或更换浏览器后重试。"); }
}

export function readDemo(): DemoState {
  const raw = localStorage.getItem(DEMO_STORAGE_KEY);
  if (!raw) { const seed = makeSeed(); saveDemo(seed); return seed; }
  try {
    const state = JSON.parse(raw);
    if (state.version !== 1 || !Array.isArray(state.tasks) || !state.tasks.every(isTask) || new Set(state.tasks.map((task: Task) => task.order_id)).size !== state.tasks.length) throw new Error();
    /* 旧演示数据里的待审核求助没有审核员可处理, 读取时迁移为待接单 */
    let migrated = false;
    state.tasks = (state.tasks as DemoTask[]).map(task => {
      if (task.status !== "待审核") return task;
      migrated = true;
      const { review_note, ...rest } = task;
      void review_note;
      return { ...rest, status: "待接单" as TaskStatus };
    });
    if (migrated) {
      try { saveDemo(state); } catch { /* 迁移只影响内存视图, 存储不可写时仍允许本次读取 */ }
    }
    return state;
  } catch { throw new Error("演示数据格式不正确。请点击“重置演示数据”重新载入示例；已有演示记录将被清除。"); }
}

export function currentDemoUser() {
  return DEMO_USERS.find(user => user.user_id === localStorage.getItem(DEMO_ACTOR_KEY)) || DEMO_USERS[0];
}

/* 非求助参与者只拿到公开摘要, 审核结论同样不下发 */
export function publicTask(task: Task): Task {
  const { item_note, proof_url, cancel_reason, cancel_by, review_note, ...summary } = task as DemoTask;
  void item_note; void proof_url; void cancel_reason; void cancel_by; void review_note;
  return summary;
}

export function demoSnapshot(user: User) {
  return readDemo().tasks.filter(task => task.status === "待接单" || isParticipant(task, user)).map(task => isParticipant(task, user) ? task : publicTask(task));
}

export function resetDemo() { saveDemo(makeSeed()); }

/* 演示模式没有审核员身份, 发布后直接进入待接单, 保证接单链路可完整走通 */
export function createDemoTask(draft: TaskDraft, user: User): DemoTask {
  if (!canPublishTask(user)) throw new Error("当前账号不能发布求助，请使用普通用户或开发者身份");
  const errors = validateDraft(draft);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  const state = readDemo();
  const now = new Date().toISOString();
  const task: DemoTask = { ...draft, title: draft.title.trim(), item_note: draft.item_note?.trim() || "", order_id: `XKO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, publisher_id: user.user_id, publisher_name: user.display_name, taker_id: null, taker_name: null, status: "待接单", created_at: now, updated_at: now };
  state.tasks.unshift(task); saveDemo(state); return task;
}

/* 演示模式修改或重新提交后直接进入待接单, 清空驳回结论 */
export function resubmitDemoTask(id: string, draft: TaskDraft, user: User): DemoTask {
  if (!canPublishTask(user)) throw new Error("当前账号不能发布求助，请使用普通用户或开发者身份");
  const errors = validateDraft(draft);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  const state = readDemo();
  const task = state.tasks.find(item => item.order_id === id);
  if (!task) throw new Error("求助不存在或已经移除，请刷新后重试");
  if (task.publisher_id !== user.user_id) throw new Error("只有发布者可以修改并重新提交求助");
  if (task.status !== "已驳回" && task.status !== "待审核") throw new Error("只有待审核或已被驳回的求助可以修改，请刷新后检查求助状态");
  task.title = draft.title.trim();
  task.order_type = draft.order_type;
  task.pickup_location = draft.pickup_location;
  task.delivery_location = draft.delivery_location;
  task.expect_time = draft.expect_time;
  task.fee = draft.fee;
  task.item_note = (draft.item_note || "").trim();
  delete task.review_note;
  task.status = "待接单";
  task.updated_at = new Date().toISOString();
  saveDemo(state); return task;
}

export function updateDemoTask(id: string, action: TaskAction, user: User, payload?: string): DemoTask {
  const state = readDemo();
  const task = state.tasks.find(item => item.order_id === id);
  if (!task) throw new Error("求助不存在或已经移除，请刷新后重试");
  if (!canAct(task, user, action)) throw new Error("当前身份或求助状态不允许此操作，请刷新后检查求助状态");
  if (action === "claim") { task.taker_id = user.user_id; task.taker_name = user.display_name; task.status = "已接单"; }
  if (action === "start") task.status = "进行中";
  if (action === "deliver") {
    if (!payload || !/^data:image\/(jpeg|png|webp);base64,/.test(payload)) throw new Error("请先提供有效的送达凭证图片");
    task.proof_url = payload; task.status = "待确认";
  }
  if (action === "confirm") {
    if (!task.proof_url) throw new Error("缺少送达凭证，暂时无法确认完成");
    task.status = "已完成";
  }
  if (action === "cancel") {
    if (!payload?.trim() || payload.trim().length > 200) throw new Error("请填写1—200字的取消原因");
    task.cancel_reason = payload.trim(); task.cancel_by = user.user_id; task.status = "已取消";
  }
  task.updated_at = new Date().toISOString(); saveDemo(state); return task;
}

export async function proofToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("无法读取这张图片，请选择有效的JPG、PNG或WebP图片"); });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前浏览器无法处理凭证图片");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } finally { bitmap.close(); }
}

export { CAMPUS_LOCATIONS };
