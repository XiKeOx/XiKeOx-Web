import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { emailInUse, emailVerificationEnabled, issueEmailCode } from "@/lib/server/email-verification";
import { isEmail, normalizeEmail } from "@/lib/server/mailer";
import { isSettingEnabled } from "@/lib/server/settings";

/* 注册验证码: 未登录可请求, 受功能开关与邮箱可用性约束, 邮件发送失败直接返回 502。作者: XiKeOx */

export async function POST(request: Request) {
  return serve(async () => {
    if (!(await isSettingEnabled("feature.registration"))) {
      throw new ApiError(403, "系统当前未开放自助注册, 请联系管理员或开发者开通账号");
    }
    if (!emailVerificationEnabled()) throw new ApiError(403, "邮箱验证已关闭, 注册无需邮箱验证码");
    const body = await readJson<{ email?: unknown }>(request);
    const email = normalizeEmail(body.email);
    if (!isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
    if (await emailInUse(email)) throw new ApiError(409, "该邮箱已被使用");
    await issueEmailCode({ email, purpose: "register" });
    return ok({ sent: true });
  });
}
