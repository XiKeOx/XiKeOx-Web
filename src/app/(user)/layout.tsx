import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { TaskProvider } from "@/components/task-provider";

export default function UserLayout({ children }: { children: ReactNode }) {
  return <TaskProvider><AppShell>{children}</AppShell></TaskProvider>;
}
