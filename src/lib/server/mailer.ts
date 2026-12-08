import { randomBytes } from "node:crypto";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

/* SMTP 邮件发送: 直接使用内置 net/tls 完成隐式 TLS 连接与 AUTH LOGIN, 不引入额外依赖。
   邮件正文统一在末尾附带项目署名。配置来自环境变量, 不写入代码。作者: XiKeOx */

const SIGNATURE = "XiKeOx · 西科牛";
const SMTP_TIMEOUT_MS = 15000;

type MailConfig = { host: string; port: number; secure: boolean; user: string; password: string; from: string };

function readConfig(): MailConfig | null {
  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const password = process.env.SMTP_PASSWORD || "";
  const from = (process.env.SMTP_FROM || user).trim();
  if (!host || !user || !password || !from) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host, port: Number.isInteger(port) ? port : 465,
    secure: (process.env.SMTP_SECURE || "true").toLowerCase() !== "false",
    user, password, from,
  };
}

export function mailConfigured(): boolean {
  return readConfig() !== null;
}

/* 邮件地址只做基本格式校验, 并拒绝换行, 防止头注入 */
export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isEmail(value: unknown): boolean {
  const email = normalizeEmail(value);
  return email.length >= 6 && email.length <= 120 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && !/[\r\n]/.test(email);
}

function encodeHeader(value: string): string {
  return "=?UTF-8?B?" + Buffer.from(value, "utf8").toString("base64") + "?=";
}

type Reply = { code: number; text: string };

class SmtpClient {
  private readonly socket: TLSSocket | Socket;
  private buffer = "";
  private resolver: ((reply: Reply) => void) | null = null;
  private rejecter: ((error: Error) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(socket: TLSSocket | Socket) {
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.on("data", chunk => { this.buffer += chunk; this.parse(); });
    socket.on("error", error => this.fail(error instanceof Error ? error : new Error(String(error))));
    socket.on("close", () => { this.closed = true; this.fail(new Error("邮件服务器断开连接")); });
  }

  private parse(): void {
    if (!this.resolver) return;
    const lines = this.buffer.split("\r\n");
    const complete = lines.slice(0, -1);
    const last = complete[complete.length - 1];
    if (!last || !/^\d{3} /.test(last)) return;
    const reply = { code: Number(last.slice(0, 3)), text: complete.join("\n") };
    this.buffer = lines[lines.length - 1];
    const resolve = this.resolver;
    this.resolver = null;
    this.rejecter = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    resolve(reply);
  }

  private fail(error: Error): void {
    const reject = this.rejecter;
    this.resolver = null;
    this.rejecter = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    reject?.(error);
  }

  receive(): Promise<Reply> {
    if (this.closed) return Promise.reject(new Error("邮件服务器已断开"));
    if (this.resolver) return Promise.reject(new Error("邮件会话状态异常"));
    return new Promise<Reply>((resolve, reject) => {
      this.resolver = resolve;
      this.rejecter = reject;
      this.timer = setTimeout(() => this.fail(new Error("邮件服务器响应超时")), SMTP_TIMEOUT_MS);
      this.parse();
    });
  }

  async command(line: string, expected: number[]): Promise<Reply> {
    this.socket.write(line + "\r\n");
    const reply = await this.receive();
    if (!expected.includes(reply.code)) throw new Error("邮件服务器返回 " + reply.code);
    return reply;
  }

  writeData(message: string): void {
    this.socket.write(message + "\r\n.\r\n");
  }

  close(): void {
    this.closed = true;
    try { this.socket.write("QUIT\r\n"); } catch { /* 已断开时忽略 */ }
    this.socket.destroy();
  }
}

function openSocket(config: MailConfig): Promise<TLSSocket | Socket> {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
      : netConnect({ host: config.host, port: config.port });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error("连接邮件服务器超时")); }, SMTP_TIMEOUT_MS);
    socket.once(config.secure ? "secureConnect" : "connect", () => { clearTimeout(timer); resolve(socket); });
    socket.once("error", error => { clearTimeout(timer); reject(error); });
  });
}

function buildMessage(config: MailConfig, input: { to: string; subject: string; text: string }): string {
  const body = (input.text.trimEnd() + "\n\n" + SIGNATURE).replace(/\r\n/g, "\n");
  const encodedBody = Buffer.from(body, "utf8").toString("base64").replace(/.{1,76}/g, line => line + "\r\n");
  return [
    "From: " + encodeHeader("西科牛") + " <" + config.from + ">",
    "To: <" + input.to + ">",
    "Subject: " + encodeHeader(input.subject),
    "Date: " + new Date().toUTCString(),
    "Message-ID: <" + randomBytes(12).toString("hex") + "@xikeox.local>",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n");
}

async function withSession<T>(config: MailConfig, work: (client: SmtpClient) => Promise<T>): Promise<T> {
  const socket = await openSocket(config);
  const client = new SmtpClient(socket);
  try {
    const greeting = await client.receive();
    if (greeting.code !== 220) throw new Error("邮件服务器未就绪");
    await client.command("EHLO xikeox.local", [250]);
    await client.command("AUTH LOGIN", [334]);
    await client.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
    await client.command(Buffer.from(config.password, "utf8").toString("base64"), [235]);
    return await work(client);
  } finally {
    client.close();
  }
}

/* 自检: 连接并完成认证后退出, 不发送邮件 */
export async function verifyMailConnection(): Promise<void> {
  const config = readConfig();
  if (!config) throw new Error("邮件服务未配置");
  await withSession(config, async () => undefined);
}

export async function sendMail(input: { to: string; subject: string; text: string }): Promise<void> {
  const config = readConfig();
  if (!config) throw new Error("邮件服务未配置");
  const to = normalizeEmail(input.to);
  if (!isEmail(to) || !isEmail(config.from)) throw new Error("邮件地址格式不正确");
  if (/[\r\n]/.test(input.subject)) throw new Error("邮件主题不能包含换行");
  const message = buildMessage(config, { to, subject: input.subject, text: input.text });
  await withSession(config, async client => {
    await client.command("MAIL FROM:<" + config.from + ">", [250]);
    await client.command("RCPT TO:<" + to + ">", [250, 251]);
    await client.command("DATA", [354]);
    client.writeData(message);
    const accepted = await client.receive();
    if (accepted.code !== 250) throw new Error("邮件服务器拒收");
  });
}

/* 验证码邮件: 正文包含验证码, 有效期与用途, 末尾由 sendMail 统一追加署名 */
export async function sendVerificationCode(to: string, code: string, purpose: "register" | "change"): Promise<void> {
  const subject = purpose === "register" ? "西科牛注册验证码" : "西科牛邮箱变更验证码";
  const action = purpose === "register" ? "注册西科牛账号" : "修改账号邮箱";
  const text = [
    "你正在" + action + ", 验证码: " + code,
    "",
    "验证码 10 分钟内有效, 仅可使用一次。如非本人操作, 请忽略本邮件。",
    "为保护账号安全, 请勿把验证码转发给他人。",
  ].join("\n");
  await sendMail({ to, subject, text });
}
