"use client";

import { TaskProvider } from "./task-provider";
import type { ReactNode } from "react";

/* 演示数据提供者: 固定使用浏览器本地数据, 与正式页面的接口提供者完全分离。作者: XiKeOx */
export function DemoProvider({ children }: { children: ReactNode }) {
  return <TaskProvider mode="demo">{children}</TaskProvider>;
}
