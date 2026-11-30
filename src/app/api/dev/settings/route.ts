import { ok, readJson, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { settingsView, updateSettings, validateSettingsPayload } from "@/lib/server/settings";

/* 系统设置: 读取对员工开放, 修改仅开发者, 变更写审计。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    return ok({ settings: await settingsView() });
  }, request);
}

export async function PATCH(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    const body = await readJson<unknown>(request);
    const changes = validateSettingsPayload(body);
    const updated = await updateSettings(user, changes);
    return ok({ settings: await settingsView(), applied: updated });
  }, request);
}
