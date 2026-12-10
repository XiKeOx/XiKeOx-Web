"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/* 导航栏是独立滚动区: 跨路由组切换会重建外壳, 用会话级存储恢复滚动位置。作者: XiKeOx */

const STORAGE_PREFIX = "xikeox:sidebar-scroll:";

export function useSidebarScroll(owner: string) {
  const ref = useRef<HTMLElement | null>(null);
  const pathname = usePathname();
  const storageKey = STORAGE_PREFIX + owner;

  function restore() {
    const element = ref.current;
    if (!element) return;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (raw === null) return;
      const value = Number(raw);
      if (Number.isFinite(value)) element.scrollTop = value;
    } catch {
      /* 隐私模式下不可用, 保持默认位置 */
    }
  }

  function remember() {
    const element = ref.current;
    if (!element) return;
    try {
      window.sessionStorage.setItem(storageKey, String(element.scrollTop));
    } catch {
      /* 存储不可用时不阻断导航 */
    }
  }

  useEffect(() => {
    restore();
    return () => remember();
  }, [storageKey]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        remember();
      });
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      element.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      remember();
    };
  }, [storageKey]);

  useEffect(() => {
    restore();
  }, [pathname, storageKey]);

  return ref;
}
