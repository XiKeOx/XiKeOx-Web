#!/usr/bin/env node
/* 接口冒烟脚本: 用真实接口跑一遍任务闭环, 互评, 工单与通知, 用于本地改动后的回归。
   需要已启动的应用与一个开发者账号; 会写入带 smoke 前缀的测试账号与任务, 不回滚。
   用法: SMOKE_DEV_USER=dev SMOKE_DEV_PASSWORD=<开发者口令> node scripts/smoke-api.mjs
   可选: SMOKE_BASE 指定服务地址, 默认 http://127.0.0.1:25011
   作者: XiKeOx */

const BASE = (process.env.SMOKE_BASE || "http://127.0.0.1:25011").replace(/\/+$/, "");
const DEV_USER = process.env.SMOKE_DEV_USER || "";
const DEV_PASSWORD = process.env.SMOKE_DEV_PASSWORD || "";
const stamp = Date.now().toString(36).slice(-6);
const results = [];

function check(ok, label, detail) {
  results.push({ ok, label, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(mark + "  " + label + (ok || !detail ? "" : "  -> " + detail));
}

const jars = new Map();
function cookieOf(who) { return jars.get(who) || ""; }
function storeCookie(who, response) {
  const raw = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const value = raw.map(item => item.split(";")[0]).join("; ");
  if (value) jars.set(who, value);
}

async function call(who, path, options = {}) {
  const headers = {};
  const cookie = cookieOf(who);
  if (cookie) headers.cookie = cookie;
  let body = options.body;
  if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const response = await fetch(BASE + path, { method: options.method || "GET", headers, body, redirect: "manual" });
  storeCookie(who, response);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  return { status: response.status, data, headers: response.headers };
}

async function login(who, userId, password) {
  /* 开发者使用独立入口, 普通账号使用学号登录 */
  const response = userId === "dev"
    ? await call(who, "/api/developer/login", { method: "POST", json: { username: userId, password } })
    : await call(who, "/api/auth/login", { method: "POST", json: { user_id: userId, password } });
  return { response, ok: response.status === 200 };
}

async function main() {
  console.log("冒烟目标: " + BASE);

  const loginPage = await fetch(BASE + "/login", { redirect: "manual" });
  check(loginPage.status === 200, "登录页可访问", "HTTP " + loginPage.status);
  check(loginPage.headers.get("x-content-type-options") === "nosniff", "基础安全响应头", "缺少 nosniff");

  const anonymous = await call("anonymous", "/api/tasks?scope=market");
  check(anonymous.status === 401, "未登录访问业务接口返回 401", "HTTP " + anonymous.status);

  if (!DEV_USER || !DEV_PASSWORD) {
    console.log("未提供 SMOKE_DEV_USER 与 SMOKE_DEV_PASSWORD, 仅完成无需登录的检查");
    return finish();
  }

  const dev = await login("dev", DEV_USER, DEV_PASSWORD);
  if (!dev.ok) {
    check(false, "开发者账号登录", "HTTP " + dev.response.status + " " + JSON.stringify(dev.response.data).slice(0, 120));
    return finish();
  }
  check(true, "开发者账号登录");

  const suffix = stamp.slice(-4);
  const users = {};
  for (const role of ["user", "user", "reviewer"]) {
    const userId = "smoke" + role + suffix + Object.keys(users).length;
    const created = await call("dev", "/api/dev/users", { method: "POST", json: { user_id: userId, display_name: "冒烟" + role + Object.keys(users).length, role } });
    if (created.status !== 201) {
      check(false, "创建测试账号 " + userId, JSON.stringify(created.data).slice(0, 160));
      return finish();
    }
    users[userId] = { role, temp: created.data.data.temporary_password };
  }
  const ids = Object.keys(users);
  const [publisherId, takerId, reviewerId] = ids;
  check(true, "创建三个测试账号");

  for (const [who, userId] of [["publisher", publisherId], ["taker", takerId], ["reviewer", reviewerId]]) {
    const first = await login(who, userId, users[userId].temp);
    if (!first.ok) { check(false, "测试账号首次登录 " + userId, JSON.stringify(first.response.data).slice(0, 120)); return finish(); }
    const changed = await call(who, "/api/auth/password", { method: "POST", json: { current_password: users[userId].temp, new_password: "Smoke" + suffix + "Pass" } });
    if (changed.status !== 200) { check(false, "测试账号改密 " + userId, JSON.stringify(changed.data).slice(0, 120)); return finish(); }
    await login(who, userId, "Smoke" + suffix + "Pass");
  }
  check(true, "测试账号完成首次改密");

  check((await call("taker", "/api/review/tasks")).status === 403, "普通用户不能读取审核队列");
  check((await call("reviewer", "/api/admin/users")).status === 403, "审核员不能读取账号管理");
  check((await call("reviewer", "/api/admin/audit")).status === 403, "审核员不能读取审计日志");

  const draft = {
    title: "冒烟任务 " + stamp,
    order_type: "代取",
    pickup_location: "校园快递服务站",
    delivery_location: "学生公寓1栋",
    expect_time: new Date(Date.now() + 3600_000).toISOString(),
    fee: 5.5,
    item_note: "冒烟脚本创建, 可以删除",
  };
  const created = await call("publisher", "/api/tasks", { method: "POST", json: draft });
  check(created.status === 201, "发布任务进入待审核", "HTTP " + created.status);
  const orderId = created.data?.data?.order_id;
  if (!orderId) return finish();

  const hidden = await call("taker", "/api/tasks?scope=market");
  check(Array.isArray(hidden.data?.data) && !hidden.data.data.some(task => task.order_id === orderId), "待审核任务不进入任务大厅");

  const queue = await call("reviewer", "/api/review/tasks?status=" + encodeURIComponent("待审核"));
  check(Array.isArray(queue.data?.data) && queue.data.data.some(task => task.order_id === orderId), "任务出现在审核队列");

  const approved = await call("reviewer", "/api/review/tasks/" + orderId + "/decision", { method: "POST", json: { decision: "approve", note: "冒烟审核通过", expected_updated_at: created.data?.data?.updated_at } });
  check(approved.status === 200, "审核通过");

  check((await call("taker", "/api/tasks/" + orderId + "/claim", { method: "POST" })).status === 200, "接单");
  check((await call("publisher", "/api/tasks/" + orderId + "/claim", { method: "POST" })).status >= 400, "发布者不能接自己的任务");
  const conversation = await call("publisher", "/api/tasks/" + orderId + "/conversation");
  check(conversation.status === 200 && typeof conversation.data?.data?.conversation_id === "string", "接单后可打开任务会话", "HTTP " + conversation.status);
  check((await call("reviewer", "/api/tasks/" + orderId + "/conversation")).status === 403, "非参与方不能打开任务会话");
  check((await call("taker", "/api/tasks/" + orderId + "/progress", { method: "POST", json: { status: "进行中" } })).status === 200, "开始配送");

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const form = new FormData();
  form.set("status", "待确认");
  form.set("proof", new Blob([png], { type: "image/png" }), "smoke.png");
  const delivered = await call("taker", "/api/tasks/" + orderId + "/progress", { method: "POST", body: form });
  check(delivered.status === 200, "提交送达凭证");
  check((await call("publisher", "/api/tasks/" + orderId + "/confirm", { method: "POST" })).status === 200, "发布者确认完成");

  const events = await call("publisher", "/api/tasks/" + orderId + "/events");
  const actions = Array.isArray(events.data?.data) ? events.data.data.map(item => item.action) : [];
  check(["create", "review.approve", "claim", "start", "deliver", "confirm"].every(action => actions.includes(action)), "处理记录覆盖完整流转", JSON.stringify(actions));
  check((await call("reviewer", "/api/tasks/" + orderId + "/events")).status === 200, "处理角色可读处理记录");

  const reviewsBefore = await call("publisher", "/api/tasks/" + orderId + "/reviews");
  check(reviewsBefore.status === 200 && reviewsBefore.data?.data?.can_review === true, "任务完成后可以评价");
  const reviewA = await call("publisher", "/api/tasks/" + orderId + "/reviews", { method: "POST", json: { rating: 5, tags: ["准时", "态度友好"], comment: "冒烟评价" } });
  const reviewB = await call("taker", "/api/tasks/" + orderId + "/reviews", { method: "POST", json: { rating: 4, tags: ["描述准确"] } });
  check(reviewA.status === 201 && reviewB.status === 201, "双方各提交一次评价");
  check((await call("publisher", "/api/tasks/" + orderId + "/reviews", { method: "POST", json: { rating: 3 } })).status === 409, "重复评价被拒绝");
  const reviewsAfter = await call("taker", "/api/tasks/" + orderId + "/reviews");
  check(reviewsAfter.data?.data?.items?.length === 2, "任务详情返回两条评价");
  const profile = await call("taker", "/api/users/" + publisherId + "/profile");
  check(profile.status === 200 && profile.data?.data?.rating?.count === 1, "个人主页返回评分汇总");

  const ticket = await call("publisher", "/api/tickets", { method: "POST", json: { type: "feedback", title: "冒烟反馈 " + stamp, body: "冒烟脚本创建的反馈工单" } });
  check(ticket.status === 201, "创建系统反馈工单", "HTTP " + ticket.status);
  const ticketId = ticket.data?.data?.ticket_id;
  if (ticketId) {
    check((await call("dev", "/api/tickets/" + ticketId + "/claim", { method: "POST" })).status === 200, "开发者认领工单");
    check((await call("dev", "/api/tickets/" + ticketId + "/supplement", { method: "POST", json: { note: "冒烟要求补充" } })).status === 200, "要求补充材料");
    check((await call("publisher", "/api/tickets/" + ticketId + "/messages", { method: "POST", json: { body: "冒烟回复" } })).status === 200, "提交人工单回复");
    const notices = await call("dev", "/api/notifications?limit=100");
    const replied = (notices.data?.data?.items || []).filter(item => item.event_key.startsWith("ticket.replied") && item.ref_id === ticketId);
    check(replied.length === 1, "工单回复产生通知", "命中 " + replied.length + " 条");
    check((await call("dev", "/api/tickets/" + ticketId + "/resolve", { method: "POST", json: { decision: "resolve", resolution: "冒烟处理完成" } })).status === 200, "给出处理结论");
    check((await call("publisher", "/api/tickets/" + ticketId + "/reopen", { method: "POST", json: { reason: "冒烟重新打开" } })).status === 200, "提交人重新打开工单");
    check((await call("dev", "/api/tickets/" + ticketId + "/resolve", { method: "POST", json: { decision: "resolve", resolution: "冒烟再次处理完成" } })).status === 200, "重新打开后可再次给出结论");
    check((await call("publisher", "/api/tickets/" + ticketId + "/close", { method: "POST", json: { note: "冒烟确认关闭" } })).status === 200, "提交人关闭工单");
    const copied = await call("publisher", "/api/tickets/" + ticketId + "/copy", { method: "POST", json: {} });
    check(copied.status === 201, "复制工单", "HTTP " + copied.status);

    const report = await call("publisher", "/api/tickets", { method: "POST", json: { type: "report", title: "冒烟举报 " + stamp, body: "冒烟举报说明", target_type: "user", target_id: takerId } });
    check(report.status === 201, "创建举报工单", "HTTP " + report.status);
    const reportId = report.data?.data?.ticket_id;
    if (reportId) {
      check((await call("reviewer", "/api/tickets/" + reportId + "/claim", { method: "POST" })).status === 200, "审核员认领举报工单");
      check((await call("dev", "/api/tickets/" + reportId + "/transfer", { method: "POST", json: { assignee_id: DEV_USER, note: "冒烟转派给自己" } })).status === 200, "开发者转派工单");
      check((await call("dev", "/api/tickets/" + reportId + "/resolve", { method: "POST", json: { decision: "resolve", resolution: "冒烟举报处理完成" } })).status === 200, "接管后给出结论");
    }
  }

  for (const path of ["/tasks", "/my-tasks", "/profile/" + takerId, "/notifications", "/tickets"]) {
    const page = await fetch(BASE + path, { headers: { cookie: cookieOf("publisher") }, redirect: "manual" });
    check(page.status === 200, "页面可访问 " + path, "HTTP " + page.status);
  }

  return finish();
}

function finish() {
  const failed = results.filter(item => !item.ok);
  console.log("");
  console.log("结果: " + (results.length - failed.length) + "/" + results.length + " 通过");
  if (failed.length) {
    console.log("失败项:");
    for (const item of failed) console.log("  - " + item.label + (item.detail ? "  " + item.detail : ""));
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("冒烟脚本异常: " + (error instanceof Error ? error.stack : String(error)));
  process.exitCode = 1;
});
