"use client";

import { useId, useState, type ReactNode } from "react";
import { Icon } from "./icons";

/* 轻量折叠区: 用按钮和内容面板替代原生 details 的默认三角与样式。作者: XiKeOx */
export function Disclosure({ title, children, className = "", defaultOpen = false }: { title: string; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return <div className={"disclosure " + className}>
    <button type="button" className="disclosure-trigger" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <span>{title}</span>
      <Icon name="chevron" size={16} className={open ? "disclosure-chevron open" : "disclosure-chevron"} />
    </button>
    <div id={panelId} className="disclosure-panel" hidden={!open}>{children}</div>
  </div>;
}
