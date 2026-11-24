import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { deliverTask, startTask } from "@/lib/server/tasks-service";
import { PROOF_MAX_BYTES } from "@/lib/server/config";
import { validateTaskId } from "@/lib/server/tasks/validation";

/* 进度变更: JSON 载荷表示开始配送,FormData 载荷表示提交送达凭证。作者: XiKeOx */

const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"];

function proofToDataUrl(file: File): Promise<string> {
  if (!PROOF_TYPES.includes(file.type)) throw new ApiError(400, "仅支持JPG、PNG或WebP图片");
  if (file.size <= 0 || file.size > PROOF_MAX_BYTES) throw new ApiError(400, "图片须大于0且不超过5MB");
  return file.arrayBuffer().then(buffer => "data:" + file.type + ";base64," + Buffer.from(buffer).toString("base64"));
}

async function readProgressForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new ApiError(400, "请求体不是有效的表单");
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const taskId = validateTaskId(id);
    const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType === "multipart/form-data") {
      const form = await readProgressForm(request);
      if (form.get("status") !== "待确认") throw new ApiError(400, "无效的进度请求");
      const proof = form.get("proof");
      if (!(proof instanceof File)) throw new ApiError(400, "请选择一张能反映交接位置的送达凭证");
      return ok(await deliverTask(taskId, user, await proofToDataUrl(proof)));
    }
    const body = await readJson<{ status?: unknown } | null>(request);
    if (body?.status !== "进行中") throw new ApiError(400, "无效的进度请求");
    return ok(await startTask(taskId, user));
  });
}
