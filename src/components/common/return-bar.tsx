"use client";
// 다른 화면으로 가서 확인하라고 안내한 경우, 원래 있던 화면으로 돌아오는 버튼.
// 보내는 쪽 링크에 ?from=check 처럼 붙이면 이 버튼이 화면 아래에 떠 있다. (정해 둔 화면만 허용해서 아무 주소로나 가지 않는다)
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useSyncExternalStore } from "react";

export const RETURN_PAGES: Record<string, { href: string; label: string }> = {
  check: { href: "/check", label: "확인 화면" },
  ledger: { href: "/ledger", label: "급여대장" },
  payslips: { href: "/payslips", label: "전체 급여명세서" },
  send: { href: "/send", label: "발송 화면" },
};

/** 돌아갈 곳으로 보내는 링크 주소에 붙인다: withFrom("/review", "check") → "/review?from=check" */
export const withFrom = (href: string, from: keyof typeof RETURN_PAGES) => `${href}${href.includes("?") ? "&" : "?"}from=${from}`;

const noop = () => () => {};
export function useReturnTarget() {
  const from = useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).get("from") ?? "",
    () => "",
  );
  return RETURN_PAGES[from] ?? null;
}

export function ReturnBar() {
  const t = useReturnTarget();
  if (!t) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 print:hidden">
      <Link
        href={t.href}
        className="pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full bg-neutral-900 px-6 text-sm font-bold text-white shadow-lg hover:bg-neutral-800"
      >
        <ArrowLeft className="size-4" /> {t.label}으로 돌아가기
      </Link>
    </div>
  );
}
