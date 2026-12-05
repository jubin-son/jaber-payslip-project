"use client";
// 명세서 화면(/payslips, /p/[id])이 쓰는 데이터 읽기.
// 3단계에서 담당자가 확인·수정한 결과(src/app/review/review-store.ts)를 읽는다.
// 지금은 같은 브라우저 탭(sessionStorage) 안에서만 읽을 수 있다. 다른 기기에서 열리게 하려면 저장소(Supabase)가 필요하다.
import { useSyncExternalStore } from "react";
import { useParseResult } from "@/lib/store";
import { signatureOf, useReviewState } from "@/app/review/review-store";
import type { PayrollBatch } from "@/types/payroll";

/** 브라우저에서 화면이 준비됐는지. 저장된 값은 브라우저에만 있어서, 준비되기 전에 "데이터 없음"을 보여주면 깜빡인다 */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export type Reviewed =
  | { status: "loading" }
  /** 1~2단계에서 올린 파일이 없다 */
  | { status: "no-file" }
  | {
      status: "ready";
      /** 어떤 파일의 결과인지 알아보는 표식 (다른 파일을 올리면 달라진다) */
      signature: string;
      /** 담당자가 고친 값이 반영된 사업장·귀속월별 데이터. 확인·수정 화면을 열지 않았으면 올린 파일 그대로 */
      batches: PayrollBatch[];
      /** 명세서를 만들고 발송할 수 있는 직원 id: 오류가 없는 직원 (따로 '확인'을 누르지 않아도 된다) */
      issuable: Set<string>;
      /** 아직 남아 있는 오류 개수 (모든 사업장 합계) */
      errorCount: number;
    };

export function useReviewed(): Reviewed {
  const hydrated = useHydrated();
  const result = useParseResult();
  const state = useReviewState();

  if (!hydrated) return { status: "loading" };
  if (!result) return { status: "no-file" };
  // 확인·수정 화면을 거치지 않았으면 올린 파일 그대로, 거쳤으면 고친 값이 반영된 사본을 쓴다
  const signature = signatureOf(result);
  const batches = state && state.signature === signature ? state.batches : result.batches;

  const hasError = (issues: { level: string }[]) => issues.some((i) => i.level === "error");
  const errorCount = batches.reduce(
    (n, b) => n + [...b.issues, ...b.employees.flatMap((e) => e.issues)].filter((i) => i.level === "error").length,
    0,
  );
  const issuable = new Set(batches.flatMap((b) => b.employees).filter((e) => !hasError(e.issues)).map((e) => e.id));
  return { status: "ready", signature, batches, issuable, errorCount };
}

// ---------- 표시용 도우미 ----------

// 서버(PDF 만들기)에서도 쓰도록 src/lib/format.ts로 옮겼다
export { won, periodText, dateText, identityParts } from "@/lib/format";
