import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { currentEmail, emailInUse, emailVerificationEnabled, issueEmailCode } from "@/lib/server/email-verification";
import { isEmail, normalizeEmail } from "@/lib/server/mailer";

/* 邮箱变更验证码: 需要登录, 新邮箱不得与当前邮箱相同或已被其他账号占用。作者: XiKeOx */

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireActiveUser();
    if (user.role === "developer") throw new ApiError(403, "开发者账号资料由后端配置维护");
    if (!emailVerificationEnabled()) throw new ApiError(403, "邮箱验证已关闭, 更换邮箱只需当前口令");
    const body = await readJson<{ email?: unknown }>(request);
    const email = normalizeEmail(body.email);
    if (!isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
    const existing = await currentEmail(user.user_id);
    if (existing && normalizeEmail(existing) === email) throw new ApiError(400, "新邮箱与当前邮箱相同");
    if (await emailInUse(email, user.user_id)) throw new ApiError(409, "该邮箱已被其他账号使用");
    await issueEmailCode({ email, purpose: "change", userId: user.user_id });
    return ok({ sent: true });
  });
}
