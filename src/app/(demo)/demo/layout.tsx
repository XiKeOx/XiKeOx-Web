import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DemoProvider } from "@/components/demo-provider";
import { DemoShell } from "@/components/demo-shell";

export const metadata: Metadata = {
  title: { default: "演示模式 · 西科牛", template: "%s · 演示 · 西科牛" },
  description: "西科牛任务流程演示，数据仅保存在当前浏览器。",
  robots: { index: false, follow: false },
};

/* 演示区布局: 独立于正式站点, 数据全部来自浏览器本地。作者: XiKeOx */
export default function DemoLayout({ children }: { children: ReactNode }) {
  return <DemoProvider><DemoShell>{children}</DemoShell></DemoProvider>;
}
