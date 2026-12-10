"use client";

import { useEffect, useRef, useState } from "react";

/* 验证码绑定到目标邮箱, 切换邮箱时忽略旧请求的提示, 并保留各邮箱的重发间隔。作者: XiKeOx */
export function useEmailCode(sendCode: (email: string) => Promise<void>) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeNotice, setCodeNotice] = useState("");
  const [codeSending, setCodeSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const current = useRef({ target: "", version: 0 });
  const deadlines = useRef(new Map<string, number>());
  const sending = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown(Math.max(0, Math.ceil(((deadlines.current.get(current.current.target) || 0) - Date.now()) / 1000)));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  function updateEmail(value: string) {
    const target = value.trim().toLowerCase();
    if (target !== current.current.target) {
      current.current = { target, version: current.current.version + 1 };
      setCode("");
      setCodeNotice("");
      setCooldown(Math.max(0, Math.ceil(((deadlines.current.get(target) || 0) - Date.now()) / 1000)));
    }
    setEmail(value);
  }

  async function requestCode(): Promise<boolean> {
    const { target, version } = current.current;
    if (sending.current || (deadlines.current.get(target) || 0) > Date.now()) return false;
    sending.current = true;
    setCodeSending(true);
    setCodeNotice("");
    try {
      await sendCode(target);
      deadlines.current.set(target, Date.now() + 60000);
      if (current.current.target === target) setCooldown(60);
      if (current.current.version !== version) return false;
      setCodeNotice("验证码已发送至 " + target + "，请查收邮件（含垃圾箱），10 分钟内有效。");
      return true;
    } catch (error) {
      if (current.current.version === version) setCodeNotice(error instanceof Error ? error.message : "验证码发送失败，请稍后重试");
      return false;
    } finally {
      sending.current = false;
      setCodeSending(false);
    }
  }

  return { email, updateEmail, code, setCode, codeNotice, codeSending, cooldown, requestCode };
}
