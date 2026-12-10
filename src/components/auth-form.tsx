"use client";

import { useState, type CSSProperties, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Icon } from "./icons";

/* 认证页面共用构件: 字段分组, 带标签与错误提示的输入框, 内联提示与错误文案。作者: XiKeOx */

/* 单列分组复用两列网格的间距与移动端堆叠规则, 不额外新增全局样式 */
const SINGLE_COLUMN: CSSProperties = { gridTemplateColumns: "minmax(0,1fr)" };

export function AuthFieldGroup({ children }: { children: ReactNode }) {
  return <div className="form-two-cols" style={SINGLE_COLUMN}>{children}</div>;
}

/* 必要提示收进 tooltip: 页面不堆小字, 读屏仍通过隐藏文本获得说明 */
function HintTip({ id, text }: { id: string; text: string }) {
  return <>
    <span className="hint-tip" tabIndex={0} role="note" aria-describedby={id} data-tip={text}><Icon name="info" size={13} /></span>
    <span id={id} className="sr-only">{text}</span>
  </>;
}

type TextFieldProps = { id: string; label: string; error?: string; hint?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "aria-invalid" | "aria-describedby">;

export function AuthTextField({ id, label, error, hint, ...props }: TextFieldProps) {
  const [visible, setVisible] = useState(false);
  const isPassword = props.type === "password";
  const describedBy = [hint ? id + "-hint" : "", error ? "error-" + id : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label} <span>*</span></label>
      <div className={isPassword ? "password-input" : undefined}>
        <input id={id} aria-invalid={!!error} aria-describedby={describedBy} {...props} type={isPassword && visible ? "text" : props.type} />
        {isPassword && <button className="password-toggle" type="button" disabled={props.disabled} aria-label={(visible ? "隐藏" : "显示") + label} aria-controls={id} aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible ? "隐藏" : "显示"}</button>}
      </div>
      {hint ? <HintTip id={id + "-hint"} text={hint} /> : null}
      {error ? <span className="field-error" id={"error-" + id}>{error}</span> : null}
    </div>
  );
}

type TextAreaProps = { id: string; label: string; error?: string; hint?: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "aria-invalid" | "aria-describedby">;

export function AuthTextArea({ id, label, error, hint, maxLength, value, ...props }: TextAreaProps) {
  const length = value === undefined || value === null ? 0 : String(value).length;
  const describedBy = [hint ? id + "-hint" : "", maxLength ? id + "-count" : "", error ? "error-" + id : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label} <span>*</span></label>
      <textarea id={id} maxLength={maxLength} value={value} aria-invalid={!!error} aria-describedby={describedBy} {...props} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        {hint ? <HintTip id={id + "-hint"} text={hint} /> : <span />}
        {maxLength ? <span className="character-count" id={id + "-count"}>{length} / {maxLength}</span> : null}
      </div>
      {error ? <span className="field-error" id={"error-" + id}>{error}</span> : null}
    </div>
  );
}

/* 表单级错误与提示, 不使用浏览器原生弹窗 */
export function AuthAlert({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="field-error" role="alert" style={{ display: "flex", gap: 6, alignItems: "flex-start" }}><Icon name="info" size={15} /><span>{children}</span></p>;
}

export function errorMessage(error: unknown, fallback = "操作未完成，请重试"): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
