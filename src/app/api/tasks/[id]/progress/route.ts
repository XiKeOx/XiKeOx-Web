import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { deliverTask, startTask } from "@/lib/server/tasks-service";
import { PROOF_MAX_BYTES } from "@/lib/server/config";

/* 进度变更: JSON 载荷表示开始配送,FormData 载荷表示提交送达凭证。作者: XiKeOx */

const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"];

function proofToDataUrl(file: File): Promise<string> {
  if (!PROOF_TYPES.includes(file.type)) throw new ApiError(400, "仅支持JPG、PNG或WebP图片");
  if (file.size <= 0 || file.size > PROOF_MAX_BYTES) throw new ApiError(400, "图片须大于0且不超过5MB");
  return file.arrayBuffer().then(buffer => "data:" + file.type + ";base64," + Buffer.from(buffer).toString("base64"));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      if (form.get("status") !== "待确认") throw new ApiError(400, "无效的进度请求");
      const proof = form.get("proof");
      if (!(proof instanceof File)) throw new ApiError(400, "请选择一张能反映交接位置的送达凭证");
      return ok(await deliverTask(id, user, await proofToDataUrl(proof)));
    }
    const body = await readJson<{ status?: string }>(request);
    if (body.status !== "进行中") throw new ApiError(400, "无效的进度请求");
    return ok(await startTask(id, user));
  });
}
