import type { Metadata } from "next";
import { ReviewQueueView } from "@/components/review-queue";

export const metadata: Metadata = { title: "审核工作台" };

/* 审核工作台: 审核员, 管理员与开发者可进入, 队列与判定由 /api/review 提供。作者: XiKeOx */
export default function ReviewWorkbenchPage() {
  return <ReviewQueueView />;
}
