import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "西科牛 · 校园跑腿互助", template: "%s · 西科牛" },
  description: "校内学生跑腿互助平台，发布小需求，接下顺路的小忙。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
