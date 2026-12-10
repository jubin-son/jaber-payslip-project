"use client";
// 급여대장 화면: 업로드 → 직원 연결 → 수당 매핑을 마친 급여대장을 직원별 표로 보여 준다.
// 이 화면을 열면 월별 명세서 기록에도 저장된다(명세서 변환 화면과 같다). 여기서 명세서 발송·전체 명세서로 간다.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { archiveBatches } from "@/lib/archive-store";
import { incomeTypeOfEmployee, rosterStore } from "@/lib/hr-store";
import { dateText, periodText, useReviewed } from "@/app/payslips/use-reviewed";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";

const num = (n: number) => Math.round(n).toLocaleString("ko-KR");

type Column = { key: string; label: string; group: "taxed" | "taxFree" | "deduction" };

/** 표의 항목 열: 지급(과세) → 지급(비과세) → 공제 순서, 같은 묶음 안에서는 파일에 처음 나온 순서 */
function columnsOf(employees: EmployeePay[]): Column[] {
  const seen = new Map<string, Column>();
  for (const e of employees) {
    for (const i of e.earnings) {
      const group = i.taxFree ? "taxFree" : "taxed";
      const key = `${group}:${i.label}`;
      if (!seen.has(key)) seen.set(key, { key, label: i.label, group });
    }
    for (const i of e.deductions) {
      const key = `deduction:${i.label}`;
      if (!seen.has(key)) seen.set(key, { key, label: i.label, group: "deduction" });
    }
  }
  const order = { taxed: 0, taxFree: 1, deduction: 2 } as const;
  return [...seen.values()].sort((a, b) => order[a.group] - order[b.group]);
}

function amountOf(e: EmployeePay, c: Column): number {
  const list = c.group === "deduction" ? e.deductions : e.earnings.filter((i) => (c.group === "taxFree") === Boolean(i.taxFree));
  return list.filter((i) => i.label === c.label).reduce((n, i) => n + i.amount, 0);
}

const GROUP_TEXT = { taxed: "과세", taxFree: "비과세", deduction: "공제" } as const;

export function LedgerClient() {
  const reviewed = useReviewed();
  const roster = rosterStore.use();
  // 급여대장을 등록하면 월별 명세서 기록에도 저장한다 (같은 사업장·귀속월이면 최신 내용으로 덮어쓴다)
  const readyBatches = reviewed.status === "ready" ? reviewed.batches : null;
  const readyIssuable = reviewed.status === "ready" ? reviewed.issuable : null;
  useEffect(() => {
    if (readyBatches && readyIssuable) archiveBatches(readyBatches, readyIssuable);
  }, [readyBatches, readyIssuable]);

  const [idx, setIdx] = useState(0);
  const [tab, setTab] = useState<"근로소득" | "사업소득">("근로소득");

  // 귀속월 순서로 (사업장이 여러 곳이면 같은 달 안에서 사업장 이름 순)
  const batches = useMemo(
    () =>
      readyBatches
        ? [...readyBatches].sort((a, b) => a.payPeriod.localeCompare(b.payPeriod) || a.companyName.localeCompare(b.companyName))
        : [],
    [readyBatches],
  );

  if (reviewed.status === "loading") return <p className="text-muted-foreground">불러오는 중…</p>;
  if (reviewed.status === "no-file" || batches.length === 0) {
    return (
      <section className="flex flex-col items-start gap-3 rounded-3xl bg-white px-6 py-7 ring-1 ring-neutral-200">
        <p className="text-xl font-bold">아직 등록한 급여대장이 없어요</p>
        <p className="text-muted-foreground">급여대장을 올리고 직원 연결·수당 매핑을 마치면 여기에 정리돼요.</p>
        <Button asChild>
          <Link href="/upload">급여대장 올리러 가기</Link>
        </Button>
      </section>
    );
  }

  const batch = batches[Math.min(idx, batches.length - 1)];
  const sameCompany = new Set(batches.map((b) => b.companyName)).size === 1;
  const byType = (t: typeof tab) => batch.employees.filter((e) => incomeTypeOfEmployee(roster, e) === t);
  const rows = byType(tab);
  const columns = columnsOf(rows);
  const errorIds = new Set(batch.employees.filter((e) => e.issues.some((i) => i.level === "error")).map((e) => e.id));

  return (
    <div className="flex flex-col gap-6">
      {/* 달 이동 */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{periodText(batch.payPeriod)}</h2>
        <div className="flex gap-2">
          <Button variant="outline" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
            <ChevronLeft /> 이전
          </Button>
          <Button variant="outline" disabled={idx >= batches.length - 1} onClick={() => setIdx(idx + 1)}>
            다음 <ChevronRight />
          </Button>
        </div>
        {!sameCompany && (
          <span className="rounded-full bg-neutral-100 px-3 py-1 text-sm font-medium text-neutral-700">{batch.companyName}</span>
        )}
      </div>

      <div className="flex flex-col gap-1 text-sm text-neutral-600">
        <p>
          <b className="text-foreground">{batch.companyName}</b> · 급여지급일 {batch.payDate ? dateText(batch.payDate) : "미입력"} · 원본{" "}
          {batch.sourceFile}
        </p>
      </div>

      {/* 소득 구분 탭 + 버튼 */}
      <div className="flex flex-col gap-3 border-b sm:flex-row sm:items-end sm:justify-between">
        <div className="flex gap-1" role="tablist">
          {(["근로소득", "사업소득"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-base font-semibold ${
                tab === t ? "border-indigo-600 text-indigo-600" : "border-transparent text-neutral-500 hover:text-neutral-800"
              }`}
            >
              {t === "근로소득" ? "근로" : "사업"}({byType(t).length})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pb-3">
          <Button variant="outline" onClick={() => void downloadExcel(batch, rows, columns, tab)} disabled={rows.length === 0}>
            <FileSpreadsheet /> 엑셀로 저장
          </Button>
          <Button variant="outline" asChild>
            <Link href="/payslips">
              <FileText /> 전체 급여명세서
            </Link>
          </Button>
          <Button asChild>
            <Link href="/send">
              <Send /> 급여명세서 발송
            </Link>
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl bg-neutral-50 px-5 py-8 text-center text-muted-foreground">
          {tab === "근로소득" ? "근로소득" : "사업소득(3.3%)"} 직원이 없어요.
        </p>
      ) : (
        <LedgerTable rows={rows} columns={columns} errorIds={errorIds} />
      )}

      {errorIds.size > 0 && (
        <p className="text-sm text-rose-700">
          빨간 점이 있는 직원은 금액이 맞지 않아요.{" "}
          <Link href="/review" className="font-semibold underline">
            확인·수정
          </Link>
          에서 고치면 명세서를 보낼 수 있어요.
        </p>
      )}
    </div>
  );
}

function LedgerTable({ rows, columns, errorIds }: { rows: EmployeePay[]; columns: Column[]; errorIds: Set<string> }) {
  const groups = (["taxed", "taxFree", "deduction"] as const)
    .map((g) => ({ g, n: columns.filter((c) => c.group === g).length }))
    .filter((x) => x.n > 0);
  const sum = (f: (e: EmployeePay) => number) => rows.reduce((n, e) => n + f(e), 0);
  const th = "border-b border-l border-neutral-200 px-4 py-3 font-semibold whitespace-nowrap";
  const cell = "border-b border-l border-neutral-100 px-4 py-3.5 tabular-nums whitespace-nowrap";
  const td = `${cell} text-right`;
  // 앞 세 칸(No·이름·실지급액)은 옆으로 넘겨도 보이게 고정한다
  const stickyNo = "sticky left-0 z-10 w-14 min-w-14";
  const stickyName = "sticky left-14 z-10 min-w-28";

  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-neutral-200">
      <table className="w-full border-collapse bg-white text-[15px]">
        <thead className="bg-neutral-50 text-neutral-700">
          <tr>
            <th rowSpan={2} className={`${th} ${stickyNo} border-l-0 bg-neutral-50 text-center`}>
              No.
            </th>
            <th rowSpan={2} className={`${th} ${stickyName} bg-neutral-50 text-left`}>
              이름
            </th>
            <th rowSpan={2} className={`${th} bg-indigo-50 text-right text-indigo-900`}>
              실지급액
            </th>
            <th rowSpan={2} className={`${th} text-right`}>
              지급 합계
            </th>
            <th rowSpan={2} className={`${th} text-right`}>
              공제 합계
            </th>
            {groups.map(({ g, n }) => (
              <th
                key={g}
                colSpan={n}
                className={`${th} text-center ${g === "deduction" ? "bg-rose-50 text-rose-900" : "bg-sky-50 text-sky-900"}`}
              >
                {g === "deduction" ? "공제" : `지급 · ${GROUP_TEXT[g]}`}
              </th>
            ))}
          </tr>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`${th} text-right font-medium`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => (
            <tr key={e.id} className="hover:bg-neutral-50/70">
              <td className={`${cell} ${stickyNo} border-l-0 bg-white text-center text-neutral-500`}>{i + 1}</td>
              <td className={`${cell} ${stickyName} bg-white text-left font-medium`}>
                <span className="inline-flex items-center gap-1.5">
                  {e.name}
                  {errorIds.has(e.id) && <span className="size-2 rounded-full bg-rose-500" title="금액이 맞지 않아요" />}
                </span>
              </td>
              <td className={`${td} bg-indigo-50/60 font-bold text-indigo-950`}>{num(e.netPay)}</td>
              <td className={td}>{num(e.totalEarnings)}</td>
              <td className={td}>{num(e.totalDeductions)}</td>
              {columns.map((c) => {
                const a = amountOf(e, c);
                return (
                  <td key={c.key} className={`${td} ${a === 0 ? "text-neutral-300" : ""}`}>
                    {num(a)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-neutral-100 font-bold">
            <td className={`${td} ${stickyNo} border-b-0 border-l-0 bg-neutral-100`} />
            <td className={`${cell} ${stickyName} border-b-0 bg-neutral-100 text-left`}>합계 {rows.length}명</td>
            <td className={`${td} border-b-0 bg-indigo-100/70 text-indigo-950`}>{num(sum((e) => e.netPay))}</td>
            <td className={`${td} border-b-0`}>{num(sum((e) => e.totalEarnings))}</td>
            <td className={`${td} border-b-0`}>{num(sum((e) => e.totalDeductions))}</td>
            {columns.map((c) => (
              <td key={c.key} className={`${td} border-b-0`}>
                {num(sum((e) => amountOf(e, c)))}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** 지금 보고 있는 표를 그대로 엑셀 파일로 내려받는다 (금액은 숫자 칸) */
async function downloadExcel(batch: PayrollBatch, rows: EmployeePay[], columns: Column[], tab: string) {
  const XLSX = await import("xlsx");
  const head = ["No.", "이름", "실지급액", "지급 합계", "공제 합계", ...columns.map((c) => `${c.label}(${GROUP_TEXT[c.group]})`)];
  const body = rows.map((e, i) => [i + 1, e.name, e.netPay, e.totalEarnings, e.totalDeductions, ...columns.map((c) => amountOf(e, c))]);
  const sum = (f: (e: EmployeePay) => number) => rows.reduce((n, e) => n + f(e), 0);
  const foot = [
    "",
    `합계 ${rows.length}명`,
    sum((e) => e.netPay),
    sum((e) => e.totalEarnings),
    sum((e) => e.totalDeductions),
    ...columns.map((c) => sum((e) => amountOf(e, c))),
  ];
  const ws = XLSX.utils.aoa_to_sheet([head, ...body, foot]);
  ws["!cols"] = head.map((h, i) => ({ wch: i === 0 ? 5 : Math.max(10, h.length * 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, tab === "근로소득" ? "근로" : "사업");
  XLSX.writeFile(wb, `${periodText(batch.payPeriod)} 급여대장_${batch.companyName}.xlsx`);
}
