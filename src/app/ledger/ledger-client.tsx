"use client";
// 급여대장 화면: 업로드 → 직원 연결 → 수당 매핑을 마친 급여대장을 직원별 표로 보여 준다.
// 이 화면을 열면 월별 명세서 기록에도 저장된다(전체 급여명세서 화면과 같다). 직원 이름을 누르면 명세서 미리보기,
// 표 아래에는 임금명세서 기재 확인 메모가 있다. 여기서 명세서 발송·전체 명세서로 간다.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Send } from "lucide-react";
import { statementContextOf } from "@/app/payslips/payslip-card";
import { HeadcountInfo, StatementNotes } from "@/app/payslips/statement-notes";
import { statementNotes } from "@/lib/wage-statement";
import { Button } from "@/components/ui/button";
import { archiveBatches } from "@/lib/archive-store";
import { incomeTypeOfEmployee, rosterStore, settingsStore } from "@/lib/hr-store";
import { dateText, periodText, useReviewed } from "@/app/payslips/use-reviewed";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";
import { AUTO_MAPPED_KEY, type AutoMapped } from "@/lib/auto-mapped";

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
  const settings = settingsStore.use();
  // 급여대장을 등록하면 월별 명세서 기록에도 저장한다 (같은 사업장·귀속월이면 최신 내용으로 덮어쓴다)
  const readyBatches = reviewed.status === "ready" ? reviewed.batches : null;
  const readyIssuable = reviewed.status === "ready" ? reviewed.issuable : null;
  useEffect(() => {
    if (readyBatches && readyIssuable) archiveBatches(readyBatches, readyIssuable);
  }, [readyBatches, readyIssuable]);

  const [autoMapped, setAutoMapped] = useState<AutoMapped | null>(null);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(AUTO_MAPPED_KEY);
      if (raw) setAutoMapped(JSON.parse(raw) as AutoMapped);
      sessionStorage.removeItem(AUTO_MAPPED_KEY);
    } catch {}
  }, []);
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
  // 임금명세서에 꼭 적을 내용 점검 (근로형태·사업장 규모 기준). 명세서를 만들 수 있는 직원만 본다
  const ctx = statementContextOf(settings, roster, batch);
  const noted = batch.employees
    .filter((e) => !errorIds.has(e.id))
    .map((e) => ({ e, notes: statementNotes(e, ctx.forEmployee(e)) }))
    .filter((x) => x.notes.length > 0);

  return (
    <div className="flex flex-col gap-6">
      {autoMapped && (
        <div className="flex items-start justify-between gap-3 rounded-2xl bg-indigo-50 px-5 py-4 text-sm text-indigo-950">
          <p>
            <b>직원 {autoMapped.employees}명·항목 {autoMapped.items}개를 지난번 확인한 대로 자동으로 연결했어요.</b> 잘못 이어졌으면{" "}
            <Link href="/employees" className="font-semibold underline underline-offset-2">
              임직원 관리
            </Link>
            나{" "}
            <Link href="/settings" className="font-semibold underline underline-offset-2">
              기본 관리
            </Link>
            의 &apos;엑셀 항목 연결&apos;에서 바꿀 수 있어요.
          </p>
          <button type="button" aria-label="안내 닫기" className="shrink-0 text-indigo-700" onClick={() => setAutoMapped(null)}>
            ✕
          </button>
        </div>
      )}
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
        {/* 폰: 발송을 맨 위 한 줄로 크게, 나머지 둘은 반씩. 컴퓨터: 한 줄 */}
        <div className="grid grid-cols-2 gap-2 pb-3 sm:flex sm:flex-wrap">
          <Button className="col-span-2 sm:order-last" asChild>
            <Link href="/send">
              <Send /> 급여명세서 발송
            </Link>
          </Button>
          <Button variant="outline" onClick={() => void downloadExcel(batch, rows, columns, tab)} disabled={rows.length === 0}>
            <FileSpreadsheet /> 엑셀로 저장
          </Button>
          <Button variant="outline" asChild>
            <Link href="/payslips">
              <FileText /> 전체 급여명세서
            </Link>
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl bg-neutral-50 px-5 py-8 text-center text-muted-foreground">
          {tab === "근로소득" ? "근로소득" : "사업소득(3.3%)"} 직원이 없어요.
        </p>
      ) : (
        <>
          {/* 폰에서는 칸이 많은 표 대신 직원별 카드, 컴퓨터에서는 표 */}
          <LedgerCards rows={rows} errorIds={errorIds} />
          <div className="hidden sm:block">
            <LedgerTable rows={rows} columns={columns} errorIds={errorIds} />
          </div>
        </>
      )}

      {errorIds.size > 0 && (
        <p className="text-sm text-rose-700">
          금액이 맞지 않는 직원(빨간 표시)이 있어요.{" "}
          <Link href="/review" className="font-semibold underline">
            확인·수정
          </Link>
          에서 고치면 명세서를 보낼 수 있어요.
        </p>
      )}

      <section className="flex flex-col gap-3 rounded-2xl bg-white px-5 py-4 text-sm ring-1 ring-neutral-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold">
            명세서 기재 확인{" "}
            {noted.length > 0 ? <span className="text-amber-700">{noted.length}명</span> : <span className="text-emerald-700">이상 없어요</span>}
          </h3>
          <HeadcountInfo batch={batch} from="ledger" />
        </div>
        <p className="text-muted-foreground">
          근로형태·사업장 규모에 따라 임금명세서에 꼭 적어야 할 내용을 점검했어요. 담당자만 보는 메모라 직원 명세서에는 나가지 않고, 발송도 막지 않아요.
        </p>
        {noted.length > 0 && (
          <div className="flex flex-col gap-3">
            {noted.map(({ e }) => (
              <div key={e.id} className="flex flex-col gap-1">
                <p className="font-semibold">{e.name}</p>
                <StatementNotes employee={e} ctx={ctx.forEmployee(e)} bare />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** 폰 화면용: 직원 한 명에 카드 한 장. 누르면 그 직원 명세서 미리보기 */
function LedgerCards({ rows, errorIds }: { rows: EmployeePay[]; errorIds: Set<string> }) {
  const sum = (f: (e: EmployeePay) => number) => rows.reduce((n, e) => n + f(e), 0);
  return (
    <div className="flex flex-col gap-2.5 sm:hidden">
      <div className="flex items-baseline justify-between rounded-2xl bg-indigo-600 px-5 py-4 text-white">
        <span className="text-sm font-medium text-indigo-100">실지급 합계 · {rows.length}명</span>
        <span className="text-xl font-bold tabular-nums">{num(sum((e) => e.netPay))}원</span>
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((e) => {
          const error = errorIds.has(e.id);
          const body = (
            <>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-center gap-1.5 text-base font-semibold">
                  {e.name}
                  {error && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">금액 확인</span>}
                </span>
                <span className="flex flex-col text-xs leading-relaxed text-muted-foreground tabular-nums">
                  <span>지급 {num(e.totalEarnings)}</span>
                  <span>공제 {num(e.totalDeductions)}</span>
                </span>
              </div>
              <span className="flex flex-col items-end">
                <span className="text-[11px] text-muted-foreground">실지급</span>
                <span className="text-lg font-bold tabular-nums text-indigo-950">{num(e.netPay)}원</span>
              </span>
              {!error && <ChevronRight className="size-5 shrink-0 text-neutral-300" />}
            </>
          );
          return (
            <li key={e.id}>
              {error ? (
                <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-4 ring-1 ring-rose-200">{body}</div>
              ) : (
                <Link
                  href={`/p/${e.id}?preview=1&from=ledger`}
                  className="flex items-center gap-3 rounded-2xl bg-white px-4 py-4 ring-1 ring-neutral-200 active:bg-neutral-50"
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <p className="px-1 text-xs text-muted-foreground">항목별 금액은 직원을 누르거나 &apos;엑셀로 저장&apos;으로 볼 수 있어요.</p>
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
                {errorIds.has(e.id) ? (
                  <span className="inline-flex items-center gap-1.5">
                    {e.name}
                    <span className="size-2 rounded-full bg-rose-500" title="금액이 맞지 않아요" />
                  </span>
                ) : (
                  // 이름을 누르면 그 직원이 받을 명세서 미리보기 (직원 열람 기록은 남지 않는다)
                  <Link
                    href={`/p/${e.id}?preview=1&from=ledger`}
                    className="font-semibold text-indigo-700 underline decoration-indigo-200 decoration-2 underline-offset-4 hover:decoration-indigo-600"
                    title="명세서 미리보기"
                  >
                    {e.name}
                  </Link>
                )}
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
