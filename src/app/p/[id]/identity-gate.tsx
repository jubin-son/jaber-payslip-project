"use client";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { EmployeePay } from "@/types/payroll";
import { htmlLang, MESSAGES } from "@/lib/payslip-i18n";
import { useLang } from "./lang";
import { birthCandidates, matchesSecret } from "./verify";

export const box = "mx-auto flex max-w-md flex-col gap-3 rounded-2xl border bg-background p-6 shadow-sm";

const keyOf = (id: string) => `jaber.unlocked.${id}`;

// 본인 확인을 마친 직원 id는 이 탭(sessionStorage)에만 기억한다. 새로고침해도 유지되고 탭을 닫으면 다시 묻는다.
const listeners = new Set<() => void>();
function isUnlocked(id: string): boolean {
  try {
    return sessionStorage.getItem(keyOf(id)) === "1";
  } catch {
    return false;
  }
}
function unlock(id: string) {
  try {
    sessionStorage.setItem(keyOf(id), "1");
  } catch {
    // 저장이 안 되면 새로고침할 때 다시 묻는다
  }
  listeners.forEach((l) => l());
}

/**
 * 명세서를 열기 전에 본인 확인을 한다. 링크만 알면 남의 급여를 볼 수 있으면 안 되기 때문이다.
 * 담당자가 목록에서 여는 미리보기(?preview=1)는 확인 없이 연다.
 */
export function IdentityGate({
  employee,
  registryBirth,
  children,
}: {
  employee: EmployeePay;
  /** 임직원 관리 명부에 등록된 생년월일. 급여대장 파일에 생년월일이 없을 때 쓴다 */
  registryBirth?: string;
  children: ReactNode;
}) {
  const lang = useLang();
  const t = MESSAGES[lang];
  const births = birthCandidates(employee.birthDate, registryBirth);
  const unlocked = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => isUnlocked(employee.id),
    () => false,
  );
  const preview = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("preview"),
    () => false,
  );
  if (unlocked || preview) return <>{children}</>;

  if (births.length === 0) {
    return (
      <div lang={htmlLang(lang)} className={`${box} text-center`}>
        <h1 className="text-lg font-semibold">{t.gateNoBirthTitle}</h1>
        <p className="text-sm text-muted-foreground">
          {t.gateNoBirthText}
        </p>
      </div>
    );
  }

  return (
    <SecretForm
      onSubmit={async (value) => {
        if (!matchesSecret(births, value)) return "wrong";
        unlock(employee.id);
        return "ok";
      }}
    />
  );
}

export type SecretResult = "ok" | "wrong" | "locked" | "error";

const WRONG_TEXT = { wrong: "gateWrong", locked: "gateLocked", error: "gateError" } as const;

/** 본인 확인 비밀번호 입력 칸. 확인 방법(브라우저 안·서버)은 onSubmit이 정한다 */
export function SecretForm({ onSubmit }: { onSubmit: (value: string) => Promise<SecretResult> }) {
  const lang = useLang();
  const t = MESSAGES[lang];
  const [value, setValue] = useState("");
  const [result, setResult] = useState<Exclude<SecretResult, "ok"> | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const r = await onSubmit(value);
    setBusy(false);
    if (r === "ok") return;
    setResult(r);
    setValue("");
  }

  return (
    <form lang={htmlLang(lang)} onSubmit={submit} className={box}>
      <h1 className="text-lg font-semibold">{t.gateTitle}</h1>
      <p className="text-sm text-muted-foreground">
        {t.gateTextBefore}
        <b className="text-foreground">{t.gateTextBold}</b>
        {t.gateTextAfter}
      </p>
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value.replace(/\D/g, "").slice(0, 6));
          setResult(null);
        }}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        placeholder={t.gatePlaceholder}
        aria-label={t.gateTextBold}
        className="rounded-md border bg-background px-3 py-2 text-center text-sm tracking-widest outline-none focus:border-ring"
      />
      <p className="text-xs text-muted-foreground">{t.gateExample}</p>
      {result && (
        <p role="alert" className="text-sm text-red-600">
          {t[WRONG_TEXT[result]]}
        </p>
      )}
      <Button type="submit" disabled={busy || value.length !== 6}>
        {busy ? t.gateChecking : t.gateConfirm}
      </Button>
    </form>
  );
}
