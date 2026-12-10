"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";

/* 一次性账号明文: 只存在当前组件状态, 离开页面即失去, 不写回存储。作者: XiKeOx */
export function AccountCredential({ userId, password, label = "初始密码" }: { userId: string; password: string; label?: string }) {
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText("账号: " + userId + "\n密码: " + password);
      setStatus("账号与密码已复制");
    } catch {
      setStatus("复制失败, 请手动选择密码");
    }
  }

  return <div className="admin-secret">
    <Icon name="info" size={18} />
    <span>账号 <strong>{userId}</strong> 的{label}:</span>
    <code>{password}</code>
    <button type="button" className="text-button" onClick={() => void copy()}>复制账号与密码</button>
    <p>该明文仅在本页显示一次, 离开或刷新后无法再次查看。请通过安全渠道转交; 账号首次登录必须先修改密码。</p>
    {status && <p className="field-success" role="status">{status}</p>}
    <Link className="button secondary compact" href="/admin/users"><Icon name="back" size={16} />返回账号列表</Link>
  </div>;
}
