"use client";
// 2단계(화면 기준): 급여명세서 확인·수정 화면.
// 업로드에서 '명세서 변환하기'로 정리한 결과(src/lib/store.ts)를 읽어 보여준다. 올린 파일이 없으면 안내만 보여준다.
// 구성: 맨 위 숫자 오류 의심 안내 · 왼쪽 직원 목록 · 오른쪽 명세서에 들어갈 내용(수정). 명세서 모양은 다음 단계(명세서 변환)에서 본다
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useParseResult } from "@/lib/store";
import type { ParseResult } from "@/lib/parser/extract";
import {
  addLog,
  resetReview,
  signatureOf,
  updateReview,
  useReviewState,
  type EditLog,
  type ReviewState,
  type TotalField,
} from "./review-store";
import { checkEmployee } from "@/lib/parser/checks";
import { explainMismatches, hintContextOf, type HintContext, type HintFix, type MismatchCase } from "@/lib/parser/mismatch-hints";
import { AiGuessBox } from "./ai-guess";
import {
  DEDUCTION_CATEGORIES,
  EARNING_CATEGORIES,
  type EmployeePay,
  type Issue,
  type PayCategory,
  type PayItem,
  type PayrollBatch,
} from "@/types/payroll";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertTriangle, CheckCircle2, Copy, Lightbulb, Mail, MessageSquare, Phone, Send, X } from "lucide-react";
import { buildInquiry, inquiryEmployees, isTaxFreeWarning, isEmail, isPhone, mailtoLink, smsLink, telLink } from "@/lib/accountant-mail";
import { companyOf, settingsStore, updateBusiness, useOwner } from "@/lib/hr-store";
import { useArchive } from "@/lib/archive-store";
import { compareMonths, findPrevBatch, prevPeriodOf, type DiffNote, type MonthDiff } from "@/lib/month-diff";
import { CalendarClock, ChevronDown } from "lucide-react";

// ---------- 작은 도우미 ----------

const won = (n: number) => n.toLocaleString("ko-KR");
const sum = (xs: PayItem[]) => xs.reduce((a, b) => a + b.amount, 0);
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** "11. 19. 14:32" */
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const fmtValue = (v: EditLog["before"]) => (v === null || v === "" ? "없음" : typeof v === "number" ? `${won(v)}원` : v);

/** 그 칸을 마지막으로 고친 시각 */
function lastEditAt(history: EditLog[], employeeId: string, field: string): string | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.employeeId === employeeId && h.field === field && h.kind !== "category") return h.at;
  }
  return undefined;
}

type ItemGroup = "earnings" | "deductions";

/** 담당자가 직접 추가한 항목 표시. 스키마를 바꾸지 않으려고 source.text에 표시를 남긴다 */
const ADDED_MARK = "담당자가 추가";
const isAdded = (it: PayItem) => it.source?.text === ADDED_MARK;

/** 이 분류로 바꾸거나 추가하면 비과세로 표시하는 지급 항목 (파서 사전의 기본 비과세 분류와 같다) */
const TAX_FREE_CATEGORIES: PayCategory[] = ["식대", "차량유지비"];

/** 검산으로 다시 만드는 issue. 나머지(매칭·수신동의·분류 등)는 그대로 둔다 */
const RECHECK_CODES: Issue["code"][] = ["SUM_MISMATCH", "NET_MISMATCH", "RATE_OUT_OF_RANGE", "TAX_FREE_LIMIT"];
/** 담당자가 그 칸을 직접 고치면 "확인했다"고 보고 지우는 issue */
const CLEARED_BY_EDIT: Issue["code"][] = ["UNKNOWN_ITEM", "LOW_CONFIDENCE"];

function recheck(e: EmployeePay, touchedField?: string): Issue[] {
  const kept = e.issues.filter(
    (i) => !RECHECK_CODES.includes(i.code) && !(touchedField && i.field === touchedField && CLEARED_BY_EDIT.includes(i.code)),
  );
  const fresh = checkEmployee(e, { hasTotalEarnings: true, hasTotalDeductions: true, hasNet: true });
  return [...fresh, ...kept];
}

const LEVEL_ORDER: Issue["level"][] = ["error", "warning", "info"];
const LEVEL_TEXT: Record<Issue["level"], string> = { error: "오류", warning: "확인 필요", info: "참고" };

const LEVEL_STYLE: Record<Issue["level"], { cell: string; box: string; dot: string }> = {
  error: {
    cell: "bg-red-50 ring-1 ring-inset ring-red-300 dark:bg-red-950/40 dark:ring-red-800",
    box: "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200",
    dot: "bg-red-500",
  },
  warning: {
    cell: "bg-amber-50 ring-1 ring-inset ring-amber-300 dark:bg-amber-950/40 dark:ring-amber-800",
    box: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  info: {
    cell: "bg-sky-50 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/40 dark:ring-sky-800",
    box: "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200",
    dot: "bg-sky-500",
  },
};

/** 담당자가 고친 칸: 오류·경고·참고 색과 겹치지 않게 보라색 */
const EDITED_TEXT = "text-violet-700 dark:text-violet-300";

function EditedTag({ children = "수정" }: { children?: React.ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded bg-violet-100 px-1.5 text-[11px] font-medium leading-4 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
      {children}
    </span>
  );
}

function worst(issues: Issue[]): Issue["level"] | null {
  return LEVEL_ORDER.find((l) => issues.some((i) => i.level === l)) ?? null;
}

function issuesAt(issues: Issue[], field: string) {
  return issues.filter((i) => i.field === field || i.field?.startsWith(field + "."));
}

function count(issues: Issue[], level: Issue["level"]) {
  return issues.filter((i) => i.level === level).length;
}

// ---------- 화면 ----------

/** 브라우저에서 화면이 준비됐는지. 저장된 값은 브라우저에만 있어서, 준비되기 전에 "파일 없음"을 보여주면 깜빡인다 */
function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function ReviewClient() {
  const hydrated = useHydrated();
  const result = useParseResult();
  const state = useReviewState();
  const sig = result ? signatureOf(result) : null;

  // 새 파일을 올려 정리 결과가 바뀌면 이 화면의 상태도 새로 시작한다
  useEffect(() => {
    if (result && sig !== null && state?.signature !== sig) resetReview(result);
  }, [result, sig, state?.signature]);

  if (!hydrated) return <p className="text-muted-foreground">불러오는 중…</p>;
  if (!result) return <EmptyState />;
  if (!state || state.signature !== sig) return <p className="text-muted-foreground">불러오는 중…</p>;
  return <ReviewScreen state={state} result={result} />;
}

/** 올린 파일이 없을 때: 아무 데이터도 보여주지 않고 1단계로 안내 */
function EmptyState() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>아직 확인할 파일이 없어요</CardTitle>
        <CardDescription>급여대장을 올리고 &lsquo;명세서 변환하기&rsquo;를 누르면, 여기서 직원별 명세서 내용을 확인하고 고칠 수 있어요.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href="/upload">파일 올리러 가기</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function ReviewScreen({ state, result }: { state: ReviewState; result: ParseResult }) {
  const { batches, history, totalsBefore } = state;
  const batch: PayrollBatch = batches[state.activeBatch] ?? batches[0];
  const selected = batch?.employees.find((e) => e.id === state.selectedId) ?? batch?.employees[0];
  /** 파일 전체(모든 사업장·귀속월)의 오류. 다음 단계로 가려면 0이어야 한다 */
  const totalErrors = batches.reduce(
    (n, b) => n + count([...b.issues, ...b.employees.flatMap((e) => e.issues)], "error"),
    0,
  );
  /** 오류가 남은 직원 중 지금 고른 직원 다음 사람 (끝까지 가면 처음으로) */
  const errorList = batches.flatMap((b, bi) => b.employees.filter((e) => e.issues.some((i) => i.level === "error")).map((e) => ({ bi, id: e.id })));
  const nextError = errorList.length
    ? (errorList[(errorList.findIndex((x) => x.id === selected?.id) + 1) % errorList.length] ?? errorList[0])
    : undefined;
  const editsOf = (e: EmployeePay) =>
    [...e.earnings, ...e.deductions].filter((i) => i.edited).length + Object.keys(totalsBefore[e.id] ?? {}).length;

  /** 귀속월별로 나눠서 보여 준다. 고른 월의 사업장(배치)만 왼쪽 목록에 나온다 */
  const months = [...new Set(batches.map((b) => b.payPeriod))].sort();
  const activeMonth = batch?.payPeriod;
  const monthBatches = batches.map((b, bi) => ({ b, bi })).filter(({ b }) => b.payPeriod === activeMonth);
  const everyone = monthBatches.flatMap(({ b }) => b.employees);

  /** 지난달과 다른 점: 고른 월의 사업장마다 같이 올린 파일이나 월별 명세서 기록에서 지난달을 찾아 비교한다 */
  const archived = (useArchive() ?? []).map((a) => a.batch);
  const diffs = monthBatches.flatMap(({ b, bi }) => {
    const prev = findPrevBatch(b, batches, archived);
    return prev ? [{ b, bi, diff: compareMonths(b, prev) }] : [];
  });
  const notesOf = (id: string): DiffNote[] => diffs.flatMap(({ diff }) => diff.employees.find((x) => x.employeeId === id)?.notes ?? []);

  /** 다른 월을 고르면 그 월의 첫 사업장·첫 직원으로 옮긴다 */
  function selectMonth(period: string) {
    const bi = batches.findIndex((b) => b.payPeriod === period);
    if (bi < 0 || bi === state.activeBatch) return;
    updateReview((s) => ({ ...s, activeBatch: bi, selectedId: s.batches[bi]?.employees[0]?.id ?? "" }));
  }


  function resetAll() {
    if (history.length > 0 && !window.confirm("지금까지 고친 내용과 수정 기록이 모두 지워져요. 계속할까요?")) return;
    resetReview(result);
  }

  /** 왼쪽 목록에서 직원 고르기 (다른 사업장 직원이면 그 사업장으로 바꾼다) */
  function selectEmployee(batchIndex: number, id: string) {
    updateReview((s) => ({ ...s, activeBatch: batchIndex, selectedId: id }));
  }

  /** 직원 한 명을 고치고, 다시 검산하고, 수정 기록을 남긴다 */
  function updateEmployee(
    id: string,
    fn: (e: EmployeePay) => { next: EmployeePay; touched?: string },
    log: Omit<EditLog, "at" | "employeeId" | "employeeName">,
    extra?: (s: ReviewState) => Partial<ReviewState>,
  ) {
    updateReview((s) => {
      const target = s.batches.flatMap((b) => b.employees).find((e) => e.id === id);
      if (!target) return s;
      const nextBatches = s.batches.map((b) => ({
        ...b,
        employees: b.employees.map((e) => {
          if (e.id !== id) return e;
          const { next, touched } = fn(clone(e));
          return { ...next, issues: recheck(next, touched) };
        }),
      }));
      return {
        ...s,
        ...extra?.(s),
        batches: nextBatches,
        history: addLog(s.history, { ...log, employeeId: id, employeeName: target.name }),
      };
    });
  }

  function setItemAmount(group: ItemGroup, idx: number, amount: number) {
    const item = selected[group][idx];
    updateEmployee(
      selected.id,
      (e) => {
        const it = e[group][idx];
        const original = it.edited ? it.edited.before : it.amount;
        it.amount = amount;
        if (amount === original && !isAdded(it)) delete it.edited;
        else it.edited = { before: original, by: "user" };
        return { next: e, touched: `${group}.${idx}` };
      },
      { field: `${group}.${idx}`, kind: "amount", label: item.label, before: item.amount, after: amount },
    );
  }

  /** 빠진 항목을 직접 추가한다. 항상 맨 끝에 붙여서 원래 항목의 위치(번호)는 그대로 둔다 */
  function addItem(group: ItemGroup, label: string, category: PayCategory, amount: number) {
    const idx = selected[group].length;
    updateEmployee(
      selected.id,
      (e) => {
        e[group].push({
          label,
          category,
          amount,
          ...(group === "earnings" && TAX_FREE_CATEGORIES.includes(category) ? { taxFree: true } : {}),
          source: { text: ADDED_MARK },
          edited: { before: 0, by: "user" },
        });
        return { next: e };
      },
      { field: `${group}.${idx}`, kind: "add", label: `${label} 항목 추가`, before: null, after: amount },
    );
  }

  /** 담당자가 추가한 항목만 지울 수 있다 (파일에서 읽은 항목은 지우지 않는다) */
  function removeItem(group: ItemGroup, idx: number) {
    const item = selected[group][idx];
    if (!item || !isAdded(item)) return;
    updateEmployee(
      selected.id,
      (e) => {
        e[group].splice(idx, 1);
        return { next: e };
      },
      { field: `${group}.${idx}`, kind: "remove", label: `${item.label} 항목 삭제`, before: item.amount, after: null },
    );
  }

  function setItemCategory(group: ItemGroup, idx: number, category: PayCategory) {
    const item = selected[group][idx];
    updateEmployee(
      selected.id,
      (e) => {
        const it = e[group][idx];
        it.category = category;
        // 분류를 바꾸면 비과세 표시도 따라 바꾼다 (식대·차량유지비면 켜고, 다른 분류면 끈다).
        // 예전에는 '점심값'을 식대로 바꿔도 과세로 남고, 식대를 기본급으로 바꿔도 '비과세'가 남았다.
        if (group === "earnings" && it.category !== item.category) {
          if (TAX_FREE_CATEGORIES.includes(category)) it.taxFree = true;
          else delete it.taxFree;
        }
        return { next: e, touched: `${group}.${idx}` };
      },
      { field: `${group}.${idx}`, kind: "category", label: `${item.label} 분류`, before: item.category, after: category },
    );
  }

  /** 원인 추정에서 고른 고치기를 반영한다 (수정 기록에 남는다) */
  function applyFix(fix: HintFix) {
    if (fix.kind === "add") addItem(fix.group, fix.label, fix.category, fix.amount);
    else if (fix.kind === "amount") setItemAmount(fix.group, fix.index, fix.amount);
    else setTotal(fix.field, fix.amount);
  }

  const TOTAL_LABEL: Record<TotalField, string> = { totalEarnings: "지급합계", totalDeductions: "공제합계", netPay: "실지급액" };

  function setTotal(field: TotalField, value: number) {
    const id = selected.id;
    const original = totalsBefore[id]?.[field] ?? selected[field];
    updateEmployee(
      id,
      (e) => {
        e[field] = value;
        return { next: e, touched: field };
      },
      { field, kind: "total", label: TOTAL_LABEL[field], before: selected[field], after: value },
      (s) => {
        const mine = { ...(s.totalsBefore[id] ?? {}) };
        if (value === original) delete mine[field];
        else mine[field] = original;
        return { totalsBefore: { ...s.totalsBefore, [id]: mine } };
      },
    );
  }

  function setPayDate(v: string) {
    updateReview((s) => {
      const cur = s.batches[s.activeBatch];
      if (!cur) return s;
      const original = result.batches[s.activeBatch]?.issues ?? [];
      const batches = s.batches.map((b, i) =>
        i !== s.activeBatch
          ? b
          : {
              ...b,
              payDate: v || undefined,
              // 지급일을 채우면 "지급일 없음" 경고를 지우고, 비우면 원래 경고를 되살린다
              issues: v ? b.issues.filter((x) => x.code !== "NO_PAY_DATE") : clone(original),
            },
      );
      return {
        ...s,
        batches,
        history: addLog(s.history, {
          employeeName: cur.companyName,
          field: "payDate",
          kind: "payDate",
          label: "지급일",
          before: cur.payDate ?? null,
          after: v || null,
        }),
      };
    });
  }


  if (!batch || !selected) {
    return <p className="text-muted-foreground">직원 데이터가 없어요.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 맨 위: 월별 인건비 (여러 달을 올렸을 때만. 누르면 그 월의 직원 목록으로 바뀐다) */}
      {months.length > 1 && <MonthTabs batches={batches} months={months} active={activeMonth} onPick={selectMonth} />}

      {/* 숫자 오류 의심 내역 (한 줄로 접어 두고, 누르면 펼친다) */}
      <SuspectBanner batches={batches} onPick={selectEmployee} />

      {/* 지난달과 달라진 점 (경고만, 발송은 막지 않음) */}
      <MonthDiffBanner month={activeMonth} diffs={diffs} onPick={selectEmployee} />

      <div className="grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* 왼쪽: 인식한 임직원 목록 */}
        <aside className="flex flex-col gap-3 lg:sticky lg:top-24">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="font-bold">
              {fmtMonth(activeMonth)} 임직원 {everyone.length}명
            </h2>
          </div>
          <nav aria-label="직원 목록" className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto rounded-3xl bg-white p-3 shadow-[0_4px_24px_rgba(0,0,0,0.05)] ring-1 ring-neutral-200/70">
            {monthBatches.map(({ b, bi }) => (
              <div key={b.id} className="flex flex-col gap-1">
                <p className="truncate px-2 pt-1 text-xs font-semibold text-muted-foreground" title={b.sourceFile}>
                  {b.companyName} · {b.payPeriod}
                </p>
                {b.employees.map((e) => {
                  const lv = worst(e.issues);
                  const active = e.id === selected.id;
                  return (
                    <button
                      key={e.id}
                      onClick={() => selectEmployee(bi, e.id)}
                      aria-current={active ? "true" : undefined}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                        active ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${lv ? LEVEL_STYLE[lv].dot : "bg-transparent"}`} />
                        <span className="truncate font-medium">{e.name}</span>
                        {editsOf(e) > 0 && <EditedTag>수정</EditedTag>}
                        {notesOf(e.id).some((n) => n.level === "warning") && (
                          <span
                            title="지난달과 달라진 점이 있어요"
                            className={`shrink-0 rounded px-1 text-[10px] font-semibold ${active ? "bg-amber-400/20 text-amber-200" : "bg-amber-100 text-amber-800"}`}
                          >
                            변동
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className={`text-xs tabular-nums ${active ? "text-neutral-300" : "text-muted-foreground"}`}>{won(e.netPay)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* 오른쪽: 명세서에 들어갈 내용 (수정) */}
        <section id="employee-detail" className="flex min-w-0 scroll-mt-32 flex-col gap-4 lg:scroll-mt-24">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-white px-4 py-3 text-sm ring-1 ring-neutral-200/70">
            <span className="font-semibold">{batch.companyName}</span>
            <span className="text-muted-foreground">귀속 {batch.payPeriod}</span>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">지급일</span>
              <input
                type="date"
                value={batch.payDate ?? ""}
                onChange={(e) => setPayDate(e.target.value)}
                className={`rounded-md border px-2 py-1 ${batch.issues.some((i) => i.field === "payDate") ? LEVEL_STYLE.warning.cell : ""}`}
              />
            </label>
            <span className="ml-auto truncate text-xs text-muted-foreground" title={batch.sourceFile}>
              {batch.sourceFile} · 원본 단위 {batch.unit}
            </span>
          </div>
          {batch.issues.length > 0 && <IssueList issues={batch.issues} />}
          {notesOf(selected.id).length > 0 && <EmployeeDiffBox notes={notesOf(selected.id)} />}

          <EmployeeDetail
            key={selected.id}
            e={selected}
            sourceFile={batch.sourceFile}
            totalsBefore={totalsBefore[selected.id] ?? {}}
            history={history.filter((h) => h.employeeId === selected.id)}
            onAmount={setItemAmount}
            onAdd={addItem}
            onRemove={removeItem}
            onCategory={setItemCategory}
            onTotal={setTotal}
            cases={explainMismatches(selected, hintContextOf(batches, selected))}
            hintCtx={hintContextOf(batches, selected)}
            onFix={applyFix}
          />

          <div className="flex flex-wrap items-center gap-3 text-sm">
            {history.length > 0 && (
              <details className="flex-1">
                <summary className={`cursor-pointer ${EDITED_TEXT}`}>수정 기록 전체 보기 ({history.length}건)</summary>
                <div className="mt-2">
                  <HistoryList history={history} showEmployee />
                </div>
              </details>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" disabled={history.length === 0} onClick={resetAll}>
              처음 상태로 되돌리기
            </Button>
          </div>
        </section>
      </div>

      {/* 다음 단계 버튼은 화면 아래에 붙여 둔다 (길게 내리지 않아도 바로 누를 수 있게) */}
      <div data-bottom-bar className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <p className="text-sm text-muted-foreground">
          {totalErrors > 0 ? `빨간 표시를 고치면 다음으로 넘어갈 수 있어요 (${totalErrors}곳 남음).` : "모두 맞아요. 다음으로 넘어가세요."}
        </p>
        {totalErrors > 0 ? (
          <>
            {nextError && (
              <Button variant="outline" onClick={() => {
                  selectEmployee(nextError.bi, nextError.id);
                  document.getElementById("employee-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                다음 고칠 직원 보기
              </Button>
            )}
            <Button disabled>급여대장 등록</Button>
          </>
        ) : (
          <Button asChild>
            <Link href="/ledger">급여대장 등록</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------- 월별 인건비 ----------

/** "2026-11" → "2026년 11월" */
function fmtMonth(period?: string) {
  const m = period?.match(/^(\d{4})-(\d{1,2})$/);
  return m ? `${m[1]}년 ${Number(m[2])}월` : (period ?? "");
}

/** 귀속월마다 인건비(지급합계)를 보여 주는 탭. 고친 값이 바로 반영되고, 누르면 그 월의 직원 목록을 고칠 수 있다 */
function MonthTabs({
  batches,
  months,
  active,
  onPick,
}: {
  batches: PayrollBatch[];
  months: string[];
  active?: string;
  onPick: (period: string) => void;
}) {
  return (
    <section aria-label="월별 인건비" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="font-bold">월별 인건비</h2>
        <span className="text-xs text-muted-foreground">월을 누르면 그 달 직원 목록을 확인·수정해요</span>
      </div>
      <div role="tablist" aria-label="귀속월" className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
        {months.map((m) => {
          const emps = batches.filter((b) => b.payPeriod === m).flatMap((b) => b.employees);
          const cost = emps.reduce((n, e) => n + e.totalEarnings, 0);
          const net = emps.reduce((n, e) => n + e.netPay, 0);
          const on = m === active;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onPick(m)}
              className={`flex flex-col gap-1 rounded-2xl px-4 py-3 text-left ring-1 transition-colors ${
                on ? "bg-neutral-900 text-white ring-neutral-900" : "bg-white ring-neutral-200/70 hover:bg-neutral-50"
              }`}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{fmtMonth(m)}</span>
                <span className={`text-xs ${on ? "text-neutral-300" : "text-muted-foreground"}`}>
                  {emps.length}명
                </span>
              </span>
              <span className={`text-xs ${on ? "text-neutral-300" : "text-muted-foreground"}`}>인건비 (지급합계)</span>
              <b className="text-lg tabular-nums">{won(cost)}원</b>
              <span className={`text-xs tabular-nums ${on ? "text-neutral-300" : "text-muted-foreground"}`}>실지급액 {won(net)}원</span>
            </button>
          );
        })}
      </div>
      <p className="px-1 text-xs text-muted-foreground">직원에게 지급하는 금액의 합이에요. 회사가 따로 내는 4대보험 사업주 부담분은 포함되지 않아요.</p>
    </section>
  );
}

// ---------- 지난달과 달라진 점 ----------

const DIFF_DOT: Record<DiffNote["level"], string> = { warning: "bg-amber-500", info: "bg-sky-400" };

/** 고른 월의 모든 사업장에서 지난달과 달라진 점. 확인 필요는 펼쳐 두고, 참고는 접어 둔다 */
function MonthDiffBanner({
  month,
  diffs,
  onPick,
}: {
  month?: string;
  diffs: { b: PayrollBatch; bi: number; diff: MonthDiff }[];
  onPick: (batchIndex: number, id: string) => void;
}) {
  // 지난달 기록이 없으면 비교할 게 없으니 아무것도 보여 주지 않는다 (처음 쓰는 사장님 화면을 가볍게)
  if (!month || diffs.length === 0) return null;
  const prevMonth = fmtMonth(prevPeriodOf(month));

  type Row = { key: string; bi: number; id?: string; name: string; company: string; note: DiffNote };
  const seen = new Set<string>();
  const rows: Row[] = diffs.flatMap(({ b, bi, diff }) => [
    ...diff.left.map((l, n) => ({
      key: `${b.id}-left-${n}`,
      bi,
      name: l.name,
      company: b.companyName,
      note: {
        level: "warning" as const,
        text: `${fmtMonth(diff.prevPeriod)}에 있던 직원이 이번 달 급여대장에 없어요. 퇴사했다면 4대보험 상실 신고를, 아니라면 급여대장에서 빠지지 않았는지 확인하세요.`,
      },
    })),
    ...diff.employees.flatMap((x) => x.notes.map((note, n) => ({ key: `${x.employeeId}-${n}`, bi, id: x.employeeId, name: x.name, company: b.companyName, note }))),
  ]).filter((r) => {
    // 같은 사업장의 파일을 여러 개 올리면 같은 안내(예: 지난달 직원이 없어요)가 겹친다. 한 번만 보여 준다
    const k = `${r.company}|${r.name}|${r.note.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const warnings = rows.filter((r) => r.note.level === "warning");
  const infos = rows.filter((r) => r.note.level === "info");

  if (rows.length === 0) return null;

  const list = (items: Row[]) => (
    <ul className="mt-2 flex flex-col gap-1">
      {items.map((r) => (
        <li key={r.key}>
          <button
            type="button"
            disabled={!r.id}
            onClick={() => r.id && onPick(r.bi, r.id)}
            className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left enabled:hover:bg-amber-100/70"
          >
            <span aria-hidden className={`mt-1.5 size-2 shrink-0 self-start rounded-full ${DIFF_DOT[r.note.level]}`} />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{r.name}</span>
              {diffs.length > 1 && <span className="ml-1.5 text-xs text-amber-800/70">{r.company}</span>}
              <span className="block sm:ml-2 sm:inline">{r.note.text}</span>
            </span>
            {r.id && <span className="shrink-0 text-xs underline underline-offset-2">확인하기</span>}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <FoldBox
      tone="amber"
      label="지난달과 달라진 점"
      icon={<CalendarClock className="size-4 shrink-0" />}
      title={`${prevMonth}과 달라진 점 ${rows.length}건`}
    >
      <p className="text-xs text-amber-800/90">
        확인 필요 {warnings.length}건 · 참고 {infos.length}건
      </p>
      {warnings.length > 0 && list(warnings)}
      {infos.length > 0 &&
        (warnings.length > 0 ? (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-medium text-amber-800">참고 {infos.length}건 더 보기 (상여·입사·가불금 등)</summary>
            {list(infos)}
          </details>
        ) : (
          list(infos)
        ))}
      {rows.some((r) => r.note.text.includes("4대보험")) && (
        <p className="mt-3 border-t border-amber-200 pt-2 text-xs text-amber-900">
          입사·퇴사한 직원은 명세서로 변환하면{" "}
          <Link href="/insurance" className="font-semibold underline underline-offset-2">
            4대보험 신고 할 일
          </Link>
          에 신고 기한과 함께 모여요.
        </p>
      )}
    </FoldBox>
  );
}

const FOLD_TONE = {
  red: { box: "border-red-200 bg-red-50 text-red-900", line: "border-red-200" },
  amber: { box: "border-amber-200 bg-amber-50 text-amber-950", line: "border-amber-200" },
} as const;

/**
 * 확인할 내용을 한 줄로 접어 두는 상자. 처음 보는 사장님에게 글이 한꺼번에 쏟아지지 않게,
 * 굵은 제목(건수)만 보이고 '자세히'를 누르면 펼쳐진다. action은 접힌 채로도 누를 수 있는 버튼이다
 */
function FoldBox({
  tone,
  label,
  icon,
  title,
  action,
  children,
}: {
  tone: keyof typeof FOLD_TONE;
  label: string;
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = FOLD_TONE[tone];
  return (
    <details aria-label={label} className={`group rounded-2xl border text-sm ${t.box}`}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2 font-bold">
          {icon}
          {title}
        </span>
        <span className="ml-auto flex items-center gap-3">
          {action}
          <span className="flex items-center gap-0.5 text-xs font-medium opacity-80">
            <span className="group-open:hidden">자세히</span>
            <span className="hidden group-open:inline">접기</span>
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
          </span>
        </span>
      </summary>
      <div className={`border-t px-5 pt-3 pb-4 ${t.line}`}>{children}</div>
    </details>
  );
}

/** 고른 직원의 지난달과 달라진 점 */
function EmployeeDiffBox({ notes }: { notes: DiffNote[] }) {
  return (
    <details className="group rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-amber-900 [&::-webkit-details-marker]:hidden">
        <CalendarClock className="size-4" /> 지난달과 달라진 점 {notes.length}건
        <ChevronDown aria-hidden className="ml-auto size-4 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="mt-2 flex flex-col gap-1">
        {notes.map((n, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span aria-hidden className={`mt-1.5 size-2 shrink-0 self-start rounded-full ${DIFF_DOT[n.level]}`} />
            <span>
              <span className="mr-1 text-xs font-semibold text-amber-800">{n.level === "warning" ? "확인 필요" : "참고"}</span>
              {n.text}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ---------- 숫자 오류 의심 안내 ----------

/** 금액이 맞지 않을 때 생기는 issue (매칭·수신동의·분류 안내는 가운데 직원 화면에서 보여준다) */
const NUMBER_CODES: Issue["code"][] = ["SUM_MISMATCH", "NET_MISMATCH", "RATE_OUT_OF_RANGE"];

function SuspectBanner({ batches, onPick }: { batches: PayrollBatch[]; onPick: (batchIndex: number, id: string) => void }) {
  const rows = batches.flatMap((b, bi) =>
    b.employees.flatMap((e) => {
      const cases = e.issues.some((i) => NUMBER_CODES.includes(i.code)) ? explainMismatches(e, hintContextOf(batches, e)) : [];
      return e.issues
        .filter((i) => NUMBER_CODES.includes(i.code) && i.level !== "info")
        .map((i, n) => ({ key: `${e.id}-${i.code}-${n}`, bi, e, b, i, guess: cases.find((c) => c.field === i.field)?.hints[0] }));
    }),
  );
  const taxRows = batches.flatMap((b, bi) =>
    b.employees.flatMap((e) => e.issues.filter(isTaxFreeWarning).map((i, n) => ({ key: `${e.id}-tax-${n}`, bi, e, b, i }))),
  );
  // 숫자 오류가 있는 사업장은 아래 빨간 칸의 문의 하나에 비과세 내용도 같이 담긴다
  const numberBatches = new Set(rows.map((r) => r.b));
  const taxOnly = batches.filter((b) => !numberBatches.has(b) && taxRows.some((r) => r.b === b));
  const taxBox = taxRows.length > 0 && (
    <FoldBox
      tone="amber"
      label="비과세 한도 확인"
      icon={<AlertTriangle className="size-4 shrink-0" />}
      title={`세금 확인 ${taxRows.length}건`}
    >
      <ul className="flex flex-col gap-1">
        {taxRows.map(({ key, bi, e, b, i }) => (
          <li key={key}>
            <button
              type="button"
              onClick={() => onPick(bi, e.id)}
              className="flex w-full flex-wrap items-baseline gap-x-2 rounded-lg px-2 py-1 text-left hover:bg-amber-100"
            >
              <span className="font-semibold">{e.name}</span>
              <span className="text-xs text-amber-700">{b.companyName}</span>
              <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">{i.message}</span>
              <span className="shrink-0 text-xs underline underline-offset-2">확인하기</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-2 border-t border-amber-200 pt-3">
        <p className="text-xs">
          {taxOnly.length > 0
            ? "세금 처리가 이미 맞게 됐을 수도 있어요. 걱정되면 급여대장을 만들어 준 곳에 확인을 부탁해 보세요. 문자·메일 내용은 자동으로 써 드려요."
            : "위 빨간 칸의 문의 내용에 이 항목도 같이 담겨요."}
        </p>
        {taxOnly.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {taxOnly.map((b) => (
              <InquiryButton key={b.id} batch={b} tone="amber" />
            ))}
          </div>
        )}
      </div>
    </FoldBox>
  );
  if (rows.length === 0) {
    return (
      <>
      <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-800">
        <CheckCircle2 className="size-4 shrink-0" />
        숫자가 모두 맞아요. 맨 아래 &lsquo;급여대장 등록&rsquo;을 누르면 돼요.
      </div>
      {taxBox}
      </>
    );
  }
  // 오류(빨강)는 고쳐야 다음으로 가고, 요율 범위 같은 확인 필요(노랑)는 보고 넘어가도 된다
  const errorRows = rows.filter((r) => r.i.level === "error");
  const people = new Set(errorRows.map((r) => r.e.id)).size;
  const checkPeople = new Set(rows.filter((r) => r.i.level !== "error").map((r) => r.e.id)).size;
  const first = errorRows[0];
  return (
    <>
    <FoldBox
      tone={first ? "red" : "amber"}
      label="숫자 오류 의심 내역"
      icon={<AlertTriangle className="size-4 shrink-0" />}
      title={first ? `숫자가 안 맞는 직원 ${people}명` : `숫자를 한 번 볼 직원 ${checkPeople}명`}
      action={
        first && <Button
          type="button"
          size="sm"
          className="bg-red-600 text-white hover:bg-red-700"
          onClick={(ev) => {
            ev.preventDefault(); // 버튼을 눌러도 상자는 펼치지 않는다
            onPick(first.bi, first.e.id);
            document.getElementById("employee-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        >
          첫 번째 직원부터 고치기
        </Button>
      }
    >
      <ul className="flex flex-col gap-1">
        {rows.map(({ key, bi, e, b, i, guess }) => (
          <li key={key}>
            <button
              type="button"
              onClick={() => onPick(bi, e.id)}
              className="flex w-full flex-wrap items-baseline gap-x-2 rounded-lg px-2 py-1 text-left hover:bg-red-100"
            >
              <span className="font-semibold">{e.name}</span>
              <span className="text-xs text-red-700/80">{b.companyName}</span>
              <span className="min-w-0 flex-1">
                {i.message}
                {guess && (
                  <span className="mt-0.5 flex items-start gap-1 text-red-800/90">
                    <Lightbulb aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    추정: {guess.text}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-xs underline underline-offset-2">확인하기</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-2 border-t border-red-200 pt-3">
        <p className="text-xs text-red-800/90">숫자가 왜 틀렸는지 잘 모르겠다면, 급여대장을 만들어 준 곳에 물어보세요. 문의 메일은 자동으로 써 드려요.</p>
        <div className="flex flex-wrap gap-2">
          {batches
            .filter((b) => numberBatches.has(b) || (!taxOnly.includes(b) && inquiryEmployees(b).length > 0))
            .map((b) => (
              <InquiryButton key={b.id} batch={b} />
            ))}
        </div>
      </div>
    </FoldBox>
    {taxBox}
    </>
  );
}

// ---------- 세무사 문의 메일 ----------

/** 사업장(귀속월)별 '세무사에게 문의하기' 버튼과, 메일 내용을 보고 고칠 수 있는 창 */
function InquiryButton({ batch, tone = "red" }: { batch: PayrollBatch; tone?: "red" | "amber" }) {
  const [open, setOpen] = useState(false);
  const settings = settingsStore.use();
  const owner = useOwner();
  const company = companyOf(settings, batch.companyCode);
  const writer = company?.payrollWriter === "노무사" ? "노무사" : "세무사";
  const office = company?.payrollOffice;
  const n = inquiryEmployees(batch).length;
  return (
    <>
      <Button type="button" size="sm" variant="outline" className={tone === "red" ? "border-red-300 bg-white text-red-900 hover:bg-red-100" : "border-amber-300 bg-white text-amber-900 hover:bg-amber-100"} onClick={() => setOpen(true)}>
        <Mail aria-hidden className="size-4" />
        {writer}에게 문의하기 · {batch.companyName} {fmtMonth(batch.payPeriod)} ({n}명)
      </Button>
      {open && (
        <InquiryDialog
          key={batch.id}
          batch={batch}
          writer={writer}
          office={office}
          initialEmail={company?.payrollEmail ?? ""}
          initialPhone={company?.payrollPhone ?? ""}
          ownerName={company?.owner ?? owner?.company.owner}
          companyCode={batch.companyCode}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function InquiryDialog({
  batch,
  writer,
  office,
  initialEmail,
  initialPhone,
  ownerName,
  companyCode,
  onClose,
  inline = false,
  extras,
  onContact,
}: {
  batch: PayrollBatch;
  writer: string;
  office?: string;
  initialEmail: string;
  initialPhone: string;
  ownerName?: string;
  companyCode?: string;
  onClose?: () => void;
  /** true면 팝업이 아니라 화면에 그대로 펼친다 (확인 결과 화면). 안내 문장을 줄이고 버튼에 글자를 붙인다 */
  inline?: boolean;
  /** 사장님이 모르겠다고 한 항목(이름·지급일 등)을 문의 글에 덧붙일 문장 */
  extras?: string[];
  /** 전화·메일·문자·복사를 눌렀을 때 (확인 결과 화면에서 다음 단계를 보여 주려고) */
  onContact?: () => void;
}) {
  const init = buildInquiry(batch, office ? `${office} ${writer}` : writer, ownerName, extras);
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(initialPhone);
  const [subject, setSubject] = useState(init.subject);
  const [body, setBody] = useState(init.body);
  const [note, setNote] = useState("");
  const emailOk = isEmail(email);
  const phoneOk = isPhone(phone);
  const canSave = !!companyCode && ((emailOk && email.trim() !== initialEmail) || (phoneOk && phone.trim() !== initialPhone));
  const box = "w-full rounded-lg border bg-white px-3 py-2 text-sm";

  useEffect(() => {
    if (inline || !onClose) return;
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inline, onClose]);

  function openMailApp() {
    saveContact();
    onContact?.();
    window.location.href = mailtoLink(email, subject, body);
    setNote("메일 앱이 열리지 않으면 아래 복사 버튼을 눌러 직접 붙여 넣어 주세요.");
  }
  function openSms() {
    saveContact();
    onContact?.();
    window.location.href = smsLink(phone, `${subject}\n\n${body}`);
    setNote("컴퓨터에서는 문자 앱이 안 열릴 수 있어요. 그럴 땐 복사 버튼을 눌러 카카오톡·문자에 붙여 넣어 보내세요.");
  }
  /** 입력한 메일·연락처를 이 사업장의 사무소 정보로 저장해 둔다 (다음부터 자동으로 들어간다) */
  function saveContact() {
    if (!canSave || !companyCode) return;
    updateBusiness(companyCode, (b) => ({
      ...b,
      profile: {
        ...b.profile,
        ...(emailOk ? { payrollEmail: email.trim() } : {}),
        ...(phoneOk ? { payrollPhone: phone.trim() } : {}),
      },
    }));
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(`받는 사람: ${email || phone}\n제목: ${subject}\n\n${body}`);
      setNote("복사했어요. 메일에 붙여 넣어 보내세요.");
      onContact?.();
    } catch {
      setNote("복사하지 못했어요. 아래 내용을 직접 선택해서 복사해 주세요.");
    }
  }

  const card = (
    <div
      className={inline ? "flex w-full flex-col gap-4 rounded-3xl bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] ring-1 ring-neutral-200/70" : "flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"}
      onClick={inline ? undefined : (ev) => ev.stopPropagation()}
    >
        {!inline && (
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">{writer}에게 문의 보내기</h2>
          <p className="text-sm text-muted-foreground">
            어떤 직원의 어느 항목을 확인해야 하는지 자동으로 적어 뒀어요. 내용을 읽어 보고 필요하면 고친 뒤 보내세요.
            직원 이름과 금액만 들어 있고, 주민번호·연락처는 들어 있지 않아요.
          </p>
        </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            메일 주소 ({office ? `${office} ` : ""}{writer})
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="예: tax@office.co.kr" className={box} />
            {email && !emailOk && <span className="text-red-600">메일 주소 모양이 아니에요.</span>}
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            연락처 (문자·전화)
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="예: 010-0000-0000" className={box} />
            {phone && !phoneOk && <span className="text-red-600">전화번호를 다시 확인해 주세요.</span>}
          </label>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          둘 중 편한 쪽 하나만 있어도 돼요.{canSave && ` 보내면 이 사업장의 ${writer} 연락처로 저장해 둬서 다음부터 자동으로 들어가요.`}
        </p>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          제목
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className={box} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          내용
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={inline ? 11 : 14} className={`${box} leading-relaxed`} />
        </label>
        {note && <p role="status" className="text-sm text-emerald-700">{note}</p>}
        {inline ? (
          // 순서: 문자 → 메일 → 복사 → 전화 (문의 팝업처럼 아이콘 버튼. 이름은 마우스를 올리거나 화면 읽기로 알 수 있다)
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="icon-lg" disabled={!phoneOk} onClick={openSms} aria-label="문자로 보내기" title="문자로 보내기">
              <MessageSquare aria-hidden className="size-5" />
            </Button>
            <Button type="button" variant="outline" size="icon-lg" disabled={!emailOk} onClick={openMailApp} aria-label="메일로 보내기" title="메일로 보내기">
              <Send aria-hidden className="size-5" />
            </Button>
            <Button type="button" variant="outline" size="icon-lg" onClick={copy} aria-label="내용 복사" title="내용 복사">
              <Copy aria-hidden className="size-5" />
            </Button>
            {phoneOk ? (
              <Button variant="outline" size="icon-lg" asChild>
                <a href={telLink(phone)} onClick={() => { saveContact(); onContact?.(); }} aria-label="전화 걸기" title="전화 걸기">
                  <Phone aria-hidden className="size-5" />
                </a>
              </Button>
            ) : (
              <Button type="button" variant="outline" size="icon-lg" disabled aria-label="전화 걸기" title="전화 걸기">
                <Phone aria-hidden className="size-5" />
              </Button>
            )}
          </div>
        ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="icon-lg" onClick={onClose} aria-label="닫기" title="닫기">
            <X aria-hidden className="size-5" />
          </Button>
          <Button type="button" variant="outline" size="icon-lg" onClick={copy} aria-label="내용 복사" title="내용 복사">
            <Copy aria-hidden className="size-5" />
          </Button>
          {phoneOk && (
            <Button type="button" variant="outline" size="icon-lg" asChild>
              <a href={telLink(phone)} aria-label="전화 걸기" title="전화 걸기">
                <Phone aria-hidden className="size-5" />
              </a>
            </Button>
          )}
          <Button type="button" variant="outline" size="icon-lg" disabled={!phoneOk} onClick={openSms} aria-label="문자로 보내기" title="문자로 보내기">
            <MessageSquare aria-hidden className="size-5" />
          </Button>
          <Button type="button" size="icon-lg" disabled={!emailOk} onClick={openMailApp} aria-label="메일로 보내기" title="메일로 보내기">
            <Send aria-hidden className="size-5" />
          </Button>
        </div>
        )}
        {!emailOk && !phoneOk && <p className={`-mt-2 text-xs text-muted-foreground ${inline ? "" : "text-right"}`}>메일 주소나 연락처를 넣으면 보낼 수 있어요. 모르면 복사 버튼으로 카카오톡 등에 붙여 넣어도 돼요.</p>}
    </div>
  );
  if (inline) return card;
  return (
    <div role="dialog" aria-modal="true" aria-label={`${writer}에게 문의 보내기`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      {card}
    </div>
  );
}

// ---------- 직원 상세 ----------

type DetailProps = {
  e: EmployeePay;
  sourceFile: string;
  totalsBefore: Partial<Record<TotalField, number>>;
  /** 이 직원의 수정 기록 */
  history: EditLog[];
  onAmount: (group: ItemGroup, idx: number, amount: number) => void;
  onAdd: (group: ItemGroup, label: string, category: PayCategory, amount: number) => void;
  onRemove: (group: ItemGroup, idx: number) => void;
  onCategory: (group: ItemGroup, idx: number, category: PayCategory) => void;
  onTotal: (field: TotalField, value: number) => void;
  /** 숫자가 안 맞는 곳의 원인 추정 */
  cases: MismatchCase[];
  /** AI 예측에 넘길 단서 (같은 직원 다른 달, 같은 달 다른 직원) */
  hintCtx: HintContext;
  onFix: (fix: HintFix) => void;
};

function EmployeeDetail({ e, sourceFile, totalsBefore, history, onAmount, onAdd, onRemove, onCategory, onTotal, cases, hintCtx, onFix }: DetailProps) {
  const [focusField, setFocusField] = useState<string | null>(null);
  /** 수정 버튼을 눌렀을 때만 금액·분류를 바꿀 수 있다. 다른 직원을 고르면 key가 바뀌어 다시 보기 상태로 돌아간다 */
  const [editing, setEditing] = useState(false);
  const focused = focusField ? sourceOf(e, focusField) : null;
  const editedAt = (field: string) => lastEditAt(history, e.id, field);

  return (
    <Card>
      <CardHeader>
        <CardDescription>
          {[e.employmentType, e.department, e.position].filter(Boolean).join(" · ") || "직원"}
          {e.workInfo?.workHours ? ` · ${e.workInfo.workHours}시간` : ""}
          {e.workInfo?.hourlyWage ? ` · 시급 ${won(e.workInfo.hourlyWage)}원` : ""}
        </CardDescription>
        <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
          {e.name}
          <MatchBadge e={e} />
        </CardTitle>
        <CardAction>
          <Button size="sm" variant={editing ? "default" : "outline"} onClick={() => setEditing((v) => !v)}>
            {editing ? "완료" : "수정"}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {/* 오류가 있으면 오류만 먼저 보여 주고, 나머지 확인할 것은 접어 둔다 */}
        {e.issues.some((i) => i.level === "error") ? (
          <>
            <IssueList issues={e.issues.filter((i) => i.level === "error")} onPick={setFocusField} />
            {e.issues.some((i) => i.level !== "error") && (
              <details className="text-sm">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">그 밖에 확인할 것 {e.issues.filter((i) => i.level !== "error").length}건 보기</summary>
                <div className="mt-2">
                  <IssueList issues={e.issues.filter((i) => i.level !== "error")} onPick={setFocusField} />
                </div>
              </details>
            )}
          </>
        ) : (
          e.issues.length > 0 && <IssueList issues={e.issues} onPick={setFocusField} />
        )}
        {cases.length > 0 && <MismatchHints cases={cases} onFix={onFix} onPick={setFocusField} />}
        {/* 숫자가 안 맞거나 요율이 이상한 직원만 AI에게 원래 금액을 짐작하게 한다 */}
        {(cases.length > 0 || e.issues.some((i) => i.code === "RATE_OUT_OF_RANGE")) && (
          <AiGuessBox e={e} ctx={hintCtx} cases={cases} onPick={setFocusField} />
        )}

        <div className="grid gap-5 2xl:grid-cols-2">
          <ItemTable
            title="지급"
            group="earnings"
            items={e.earnings}
            issues={e.issues}
            categories={EARNING_CATEGORIES}
            focusField={focusField}
            onFocus={setFocusField}
            editedAt={editedAt}
            editable={editing}
            onAmount={onAmount}
            onAdd={onAdd}
            onRemove={onRemove}
            onCategory={onCategory}
          />
          <ItemTable
            title="공제"
            group="deductions"
            items={e.deductions}
            issues={e.issues}
            categories={DEDUCTION_CATEGORIES}
            focusField={focusField}
            onFocus={setFocusField}
            editedAt={editedAt}
            editable={editing}
            onAmount={onAmount}
            onAdd={onAdd}
            onRemove={onRemove}
            onCategory={onCategory}
          />
        </div>

        <div className="grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-3">
          <TotalCell label="지급합계" field="totalEarnings" e={e} calc={sum(e.earnings)} before={totalsBefore.totalEarnings} onTotal={onTotal} onFocus={setFocusField} editedAt={editedAt("totalEarnings")} editable={editing} />
          <TotalCell label="공제합계" field="totalDeductions" e={e} calc={sum(e.deductions)} before={totalsBefore.totalDeductions} onTotal={onTotal} onFocus={setFocusField} editedAt={editedAt("totalDeductions")} editable={editing} />
          <TotalCell label="실지급액" field="netPay" e={e} calc={e.totalEarnings - e.totalDeductions} before={totalsBefore.netPay} onTotal={onTotal} onFocus={setFocusField} editedAt={editedAt("netPay")} editable={editing} />
        </div>

        {focused && (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">
            <span className="text-muted-foreground">원본 위치 · </span>
            {sourceFile}
            {focused.sheet ? ` › ${focused.sheet}` : ""}
            {focused.cell ? ` › ${focused.cell} 칸` : ""}
            {focused.page ? ` › ${focused.page}쪽` : ""}
            {focused.text ? ` “${focused.text}”` : ""}
            {!focused.sheet && !focused.cell && !focused.page && " (원본 칸 정보 없음)"}
          </p>
        )}

        {history.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className={`text-sm font-medium ${EDITED_TEXT}`}>수정 기록 ({history.length}건)</h3>
            <HistoryList history={history} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function sourceOf(e: EmployeePay, field: string) {
  const [group, idx] = field.split(".");
  if ((group === "earnings" || group === "deductions") && idx !== undefined) {
    return e[group][Number(idx)]?.source ?? {};
  }
  return null; // 합계·매칭 등은 원본 칸 정보가 스키마에 없다
}

// ---------- 지급·공제 표 ----------

type ItemTableProps = {
  title: string;
  group: ItemGroup;
  items: PayItem[];
  issues: Issue[];
  categories: readonly PayCategory[];
  focusField: string | null;
  onFocus: (f: string) => void;
  editedAt: (field: string) => string | undefined;
  /** 수정 중일 때만 금액·분류를 바꾸고 항목을 추가·삭제할 수 있다 */
  editable: boolean;
  onAmount: (group: ItemGroup, idx: number, amount: number) => void;
  onAdd: (group: ItemGroup, label: string, category: PayCategory, amount: number) => void;
  onRemove: (group: ItemGroup, idx: number) => void;
  onCategory: (group: ItemGroup, idx: number, category: PayCategory) => void;
};

function ItemTable({ title, group, items, issues, categories, focusField, onFocus, editedAt, editable, onAmount, onAdd, onRemove, onCategory }: ItemTableProps) {
  const [adding, setAdding] = useState(false);
  // 수정을 마치면 열려 있던 항목 추가 칸도 닫는다
  useEffect(() => {
    if (!editable) setAdding(false);
  }, [editable]);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="pb-1 font-normal">{editable ? "원본 항목 / 표준 항목" : "항목"}</th>
            <th className="pb-1 text-right font-normal">금액(원)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, idx) => {
            const field = `${group}.${idx}`;
            const here = issuesAt(issues, field);
            const lv = worst(here);
            const isFocused = focusField === field;
            return (
              <tr key={field} className={`border-t ${lv ? LEVEL_STYLE[lv].cell : ""} ${isFocused ? "outline-2 outline-foreground" : ""}`}>
                <td className="py-1.5 pr-2 pl-1 align-top">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="font-medium">{it.label}</span>
                    {it.taxFree && <span className="text-xs text-muted-foreground">비과세</span>}
                    {it.edited && <EditedTag>{isAdded(it) ? "추가" : "수정"}</EditedTag>}
                    {editable && it.source?.cell && (
                      <button
                        type="button"
                        onClick={() => onFocus(field)}
                        className="font-mono text-xs text-muted-foreground underline-offset-2 hover:underline"
                        title="원본 위치 보기"
                      >
                        {it.source.cell}
                      </button>
                    )}
                  </div>
                  {editable && <select
                    aria-label={`${it.label} 표준 항목`}
                    value={it.category}
                    disabled={!editable}
                    onChange={(ev) => onCategory(group, idx, ev.target.value as PayCategory)}
                    className="mt-0.5 max-w-full rounded border-none bg-transparent p-0 text-xs text-muted-foreground"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>}
                </td>
                <td className="py-1.5 pr-1 text-right align-top">
                  <AmountInput
                    value={it.amount}
                    label={it.label}
                    readOnly={!editable}
                    onFocus={() => onFocus(field)}
                    onChange={(n) => onAmount(group, idx, n)}
                    className={it.edited ? `font-semibold ${EDITED_TEXT}` : ""}
                  />
                  {it.edited && isAdded(it) ? (
                    <div className={`flex items-center justify-end gap-2 text-xs ${EDITED_TEXT}`}>
                      <span>직접 추가한 항목{editedAt(field) && <> · {fmtTime(editedAt(field)!)}</>}</span>
                      {editable && (
                        <button type="button" onClick={() => onRemove(group, idx)} className="underline underline-offset-2 hover:text-red-600">
                          삭제
                        </button>
                      )}
                    </div>
                  ) : (
                    it.edited && (
                      <div className={`text-xs ${EDITED_TEXT}`}>
                        원래 <s>{won(it.edited.before)}</s>
                        {editedAt(field) && <> · {fmtTime(editedAt(field)!)}</>}
                      </div>
                    )
                  )}
                </td>
              </tr>
            );
          })}
          <tr className="border-t text-muted-foreground">
            <td className="py-1.5 pl-1">항목 합</td>
            <td className="py-1.5 pr-1 text-right tabular-nums">{won(sum(items))}</td>
          </tr>
        </tbody>
      </table>
      {!editable ? null : adding ? (
        <AddItemForm
          categories={categories}
          onCancel={() => setAdding(false)}
          onSubmit={(label, category, amount) => {
            onAdd(group, label, category, amount);
            setAdding(false);
          }}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="self-start text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground">
          + 빠진 항목 추가
        </button>
      )}
    </div>
  );
}

// ---------- 빠진 항목 추가 ----------

function AddItemForm({
  categories,
  onSubmit,
  onCancel,
}: {
  categories: readonly PayCategory[];
  onSubmit: (label: string, category: PayCategory, amount: number) => void;
  onCancel: () => void;
}) {
  const fallback = categories[categories.length - 1]; // 기타지급 / 기타공제
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<PayCategory>(fallback);
  const [amount, setAmount] = useState(0);
  const ok = label.trim().length > 0 && amount > 0;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-violet-200 bg-violet-50/50 p-2 text-sm dark:border-violet-900 dark:bg-violet-950/20">
      <input
        autoFocus
        aria-label="추가할 항목 이름"
        placeholder="항목 이름 (예: 명절상여)"
        value={label}
        onChange={(ev) => setLabel(ev.target.value)}
        className="rounded border bg-background px-2 py-1"
      />
      <div className="flex items-center gap-2">
        <select aria-label="추가할 항목의 표준 항목" value={category} onChange={(ev) => setCategory(ev.target.value as PayCategory)} className="min-w-0 flex-1 rounded border bg-background px-1 py-1 text-xs">
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="w-32">
          <input
            inputMode="numeric"
            aria-label="추가할 항목 금액"
            placeholder="금액(원)"
            value={amount ? won(amount) : ""}
            onChange={(ev) => {
              const digits = ev.target.value.replace(/[^\d]/g, "");
              setAmount(digits ? Number(digits) : 0);
            }}
            className="w-full min-w-0 rounded border bg-background px-2 py-1 text-right tabular-nums"
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          취소
        </Button>
        <Button type="button" size="sm" disabled={!ok} onClick={() => onSubmit(label.trim(), category, amount)}>
          추가
        </Button>
      </div>
    </div>
  );
}

// ---------- 합계 칸 ----------

type TotalCellProps = {
  label: string;
  field: TotalField;
  e: EmployeePay;
  calc: number;
  before?: number;
  onTotal: (field: TotalField, value: number) => void;
  onFocus: (f: string) => void;
  editedAt?: string;
  editable: boolean;
};

function TotalCell({ label, field, e, calc, before, onTotal, onFocus, editedAt, editable }: TotalCellProps) {
  const lv = worst(issuesAt(e.issues, field));
  const diff = e[field] - calc;
  return (
    <div className={`flex flex-col gap-0.5 rounded-md p-2 ${lv ? LEVEL_STYLE[lv].cell : ""}`}>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {(editable || diff !== 0) && " (원본)"}
        {before !== undefined && <EditedTag />}
      </span>
      <AmountInput
        value={e[field]}
        label={label}
        readOnly={!editable}
        onFocus={() => onFocus(field)}
        onChange={(n) => onTotal(field, n)}
        className={`text-base font-semibold ${before !== undefined ? EDITED_TEXT : ""}`}
      />
      {before !== undefined && (
        <span className={`text-right text-xs ${EDITED_TEXT}`}>
          원래 <s>{won(before)}</s>
          {editedAt && <> · {fmtTime(editedAt)}</>}
        </span>
      )}
      {(editable || diff !== 0) && (
        <span className="text-right text-xs text-muted-foreground">
          계산값 {won(calc)}
          {diff !== 0 && ` (${diff > 0 ? "+" : ""}${won(diff)})`}
        </span>
      )}
    </div>
  );
}

// ---------- 공통 조각 ----------

/** 수정 기록 목록 (최근 것부터) */
function HistoryList({ history, showEmployee = false }: { history: EditLog[]; showEmployee?: boolean }) {
  const rows = [...history].reverse();
  return (
    <ul className="flex flex-col divide-y rounded-md border text-sm">
      {rows.map((h, n) => (
        <li key={`${h.at}-${h.field}-${n}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-1.5">
          <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fmtTime(h.at)}</span>
          {showEmployee && <span className="font-medium">{h.employeeName ?? "파일"}</span>}
          <span>{h.label}</span>
          <span className="ml-auto tabular-nums">
            <s className="text-muted-foreground">{fmtValue(h.before)}</s>
            {" → "}
            <b className={EDITED_TEXT}>{fmtValue(h.after)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AmountInput({
  value,
  label,
  onChange,
  onFocus,
  readOnly = false,
  className = "",
}: {
  value: number;
  label: string;
  onChange: (n: number) => void;
  onFocus?: () => void;
  /** 수정 중이 아닐 때는 입력 칸 대신 숫자만 보여 준다 */
  readOnly?: boolean;
  className?: string;
}) {
  if (readOnly) {
    return (
      <span aria-label={`${label} 금액`} className={`block w-full px-1.5 py-0.5 text-right tabular-nums ${className}`}>
        {won(value)}
      </span>
    );
  }
  return (
    <input
      inputMode="numeric"
      aria-label={`${label} 금액`}
      value={won(value)}
      onFocus={onFocus}
      onChange={(ev) => {
        const digits = ev.target.value.replace(/[^\d]/g, "");
        onChange(digits ? Number(digits) : 0);
      }}
      className={`w-full min-w-0 cursor-text rounded border border-dashed border-neutral-300 bg-neutral-50 px-1.5 py-0.5 text-right tabular-nums hover:border-neutral-500 hover:bg-white focus:border-solid focus:border-ring focus:bg-white focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 ${className}`}
    />
  );
}

function IssueList({ issues, onPick }: { issues: Issue[]; onPick?: (field: string) => void }) {
  const sorted = [...issues].sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
  return (
    <ul className="flex flex-col gap-1.5">
      {sorted.map((i, n) => (
        <li key={`${i.code}-${i.field}-${n}`} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${LEVEL_STYLE[i.level].box}`}>
          <span className="shrink-0 font-medium">{LEVEL_TEXT[i.level]}</span>
          <span className="flex-1">{i.message}</span>
          {onPick && i.field && /^(earnings|deductions)\.\d+$|^(totalEarnings|totalDeductions|netPay)$/.test(i.field) && (
            <button type="button" className="shrink-0 text-xs underline underline-offset-2" onClick={() => onPick(i.field!)}>
              칸 보기
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const CONFIDENCE_STYLE: Record<MismatchCase["hints"][number]["confidence"], string> = {
  높음: "bg-indigo-600 text-white",
  보통: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  낮음: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
};

/** 숫자가 안 맞을 때 원인 추정. 고치기를 누르면 그 값으로 반영하고 수정 기록에 남긴다 */
function MismatchHints({ cases, onFix, onPick }: { cases: MismatchCase[]; onFix: (fix: HintFix) => void; onPick: (field: string) => void }) {
  return (
    <section aria-label="원인 추정" className="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm dark:border-indigo-900 dark:bg-indigo-950/30">
      <h3 className="flex items-center gap-1.5 font-semibold text-indigo-900 dark:text-indigo-200">
        <Lightbulb aria-hidden className="size-4 shrink-0" />
        원인 추정
        <span className="hidden text-xs font-normal text-indigo-900/70 sm:inline dark:text-indigo-200/70">· 다른 달·다른 직원·4대보험·입력 실수를 비교해 찾았어요</span>
      </h3>
      {cases.map((c) => (
        <div key={c.field} className="flex flex-col gap-2">
          <button type="button" onClick={() => onPick(c.field)} className="self-start text-left font-medium underline-offset-2 hover:underline">
            {c.title}
          </button>
          {c.hints.length === 0 ? (
            <p className="text-muted-foreground">자동으로 짐작할 만한 원인을 찾지 못했어요. 원본 파일의 이 직원 줄을 직접 확인해 주세요.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {c.hints.map((h, n) => (
                <li key={n} className="flex flex-col gap-1.5 rounded-lg bg-white px-3 py-2.5 ring-1 ring-indigo-100 sm:flex-row sm:items-start sm:gap-3 dark:bg-neutral-900 dark:ring-indigo-900">
                  <span className={`inline-flex shrink-0 items-center self-start rounded px-1.5 text-xs font-medium leading-5 ${CONFIDENCE_STYLE[h.confidence]}`}>
                    가능성 {h.confidence}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium">{h.text}</span>
                    <span className="text-xs leading-relaxed text-muted-foreground">{h.why}</span>
                  </span>
                  {h.fix && (
                    <Button type="button" size="sm" variant="outline" className="shrink-0 self-start" onClick={() => onFix(h.fix!)}>
                      {h.fixLabel ?? "이대로 고치기"}
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">추정일 뿐이라 원본과 다를 수 있어요. 고치기를 누르면 수정 기록에 남고, 처음 상태로 되돌릴 수 있어요.</p>
    </section>
  );
}

function MatchBadge({ e }: { e: EmployeePay }) {
  const m = e.match;
  if (!m || m.status === "not_found") return <Badge variant="destructive">자버 직원 못 찾음</Badge>;
  if (m.status === "ambiguous") return <Badge variant="outline">후보 {m.candidates?.length ?? 0}명</Badge>;
  return (
    <>
      {m.kakaoConsent === false && <Badge variant="outline">알림톡 미동의</Badge>}
    </>
  );
}
