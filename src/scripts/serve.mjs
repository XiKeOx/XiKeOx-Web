#!/usr/bin/env node
/* 启动器: 读取 .env 中的 HOST 与 PORT 后拉起 next dev 或 next start。
   Next 的 HTTP 服务在加载 .env 之前就已启动, 因此监听地址与端口不能只写在 .env 里,
   由本脚本读取后以命令行参数显式传入。作者: XiKeOx */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* 脚本位于 src/scripts/, 应用的运行目录是 src/ */
const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const envFile = path.join(appRoot, ".env");

const FALLBACK = { HOST: "127.0.0.1", PORT: "25011" };

/* 只解析 KEY=VALUE 形式, 支持注释, 单双引号与行尾空白; 不处理变量展开 */
function parseEnv(text) {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(separator + 1).trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) {
      value = value.slice(1, -1);
    } else {
      const comment = value.search(/\s#/);
      if (comment >= 0) value = value.slice(0, comment).trim();
    }
    result[key] = value;
  }
  return result;
}

function loadEnvFile(file) {
  if (!existsSync(file)) return {};
  try {
    return parseEnv(readFileSync(file, "utf8"));
  } catch (error) {
    console.error("[serve] 无法读取 .env: " + (error instanceof Error ? error.message : String(error)));
    return {};
  }
}

function pickEnv(fileVars, key) {
  /* 外部环境变量优先, 其次是 .env, 最后是内置默认值 */
  const value = process.env[key] ?? fileVars[key] ?? FALLBACK[key] ?? "";
  return String(value).trim();
}

const fileVars = loadEnvFile(envFile);
const mode = process.argv[2] === "start" ? "start" : "dev";
const extras = process.argv.slice(3);

const host = pickEnv(fileVars, "HOST") || FALLBACK.HOST;
const port = pickEnv(fileVars, "PORT") || FALLBACK.PORT;

const portNumber = Number(port);
if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
  console.error("[serve] PORT 必须是 1 到 65535 之间的整数, 当前值为 " + port);
  process.exit(1);
}

const hasPortFlag = extras.some((item) => item === "-p" || item === "--port" || item.startsWith("--port="));
const hasHostFlag = extras.some((item) => item === "-H" || item === "--hostname" || item.startsWith("--hostname="));

const args = [mode];
if (!hasHostFlag) args.push("-H", host);
if (!hasPortFlag) args.push("-p", String(portNumber));
args.push(...extras);

const nextBin = path.join(appRoot, "node_modules", "next", "dist", "bin", "next");
if (!existsSync(nextBin)) {
  console.error("[serve] 未找到 Next.js 可执行文件, 请先在 src/ 下执行 pnpm install");
  process.exit(1);
}

/* 命令行显式给出的参数优先于 .env, 此时只提示来源 */
if (hasHostFlag || hasPortFlag) {
  console.log("[serve] " + mode + ": 使用命令行给出的监听参数, .env 中的 HOST 与 PORT 仅作缺省");
} else {
  console.log("[serve] " + mode + ": " + host + ":" + portNumber);
}

/* .env 中的变量一并传给子进程, 外部环境变量仍然优先 */
const child = spawn(process.execPath, [nextBin, ...args], {
  cwd: appRoot,
  stdio: "inherit",
  env: { ...fileVars, ...process.env },
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
child.on("error", (error) => {
  console.error("[serve] 启动失败: " + error.message);
  process.exit(1);
});
