"use client";
// 발송 전에 담당자만 보는 임금명세서 기재 확인 메모와 사업장 규모(상시근로자) 표시.
// 급여대장 화면과 전체 급여명세서 화면에서 함께 쓴다.
import Link from "next/link";
import { withFrom } from "@/components/common/return-bar";
import { statementNotes, type StatementContext } from "@/lib/wage-statement";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";
import { useStatementContext } from "./payslip-card";

/** 사업장 규모 표시: 기본 관리 설정값인지, 급여대장 인원으로 추정했는지 */
export function HeadcountInfo({ batch, from }: { batch: PayrollBatch; from: "payslips" | "ledger" }) {
  const ctx = useStatementContext(batch);
  return (
    <span>
      상시근로자 <b>{ctx.headcount === "5이상" ? "5명 이상" : "5명 미만"}</b>{" "}
      <span className="text-muted-foreground">
        {ctx.estimated ? `(급여대장 ${ctx.count}명으로 추정 · ` : "(기본 관리 설정 · "}
        <Link href={withFrom("/settings", from)} className="underline underline-offset-2">
          바꾸기
        </Link>
        )
      </span>
    </span>
  );
}

/**
 * 발송 전에 담당자만 보는 임금명세서 기재 확인 메모. 직원 명세서에는 나가지 않는다.
 * bare: 여러 직원을 한 칸에 모아 보여 줄 때 제목·설명을 빼고 메모만 보여 준다 (설명은 바깥에 한 번)
 */
export function StatementNotes({ employee, ctx, bare }: { employee: EmployeePay; ctx: StatementContext; bare?: boolean }) {
  const notes = statementNotes(employee, ctx);
  if (notes.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      {!bare && <h3 className="font-semibold">명세서 기재 확인 {notes.length}건</h3>}
      <ul className="flex flex-col gap-1.5">
        {notes.map((n, i) => (
          <li key={i} className="flex gap-2">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.level === "warning" ? "bg-amber-500" : "bg-sky-500"}`} />
            <span>
              <span className="font-medium">{n.level === "warning" ? "확인 필요" : "참고"} · </span>
              {n.message}
            </span>
          </li>
        ))}
      </ul>
      {!bare && (
        <p className="text-xs opacity-80">근로형태·사업장 규모에 따라 임금명세서에 적을 내용을 점검한 메모예요. 금액은 바꾸지 않고, 발송도 막지 않아요.</p>
      )}
    </section>
  );
}
