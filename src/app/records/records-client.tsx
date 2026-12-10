"use client";
// 급여명세서 관리: 변환한 명세서를 귀속월 → 사업장 → 직원 순으로 찾아 본다.
// 기록은 archive-store(localStorage)에 있어서 이 브라우저에 남는다. 명세서 변환 화면을 열 때마다 최신 내용으로 저장된다.
import Link from "next/link";
import { FileDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PayslipCard, statementContextOf } from "@/app/payslips/payslip-card";
import { CompareView } from "./compare-view";
import { PdfHint } from "@/components/common/pdf-hint";
import { prevEmployeeOf, prevPeriodOf, sameCompany } from "@/lib/month-diff";
import { periodText, won } from "@/app/payslips/use-reviewed";
import { rosterStore, settingsStore } from "@/lib/hr-store";
import { useSavePdf } from "@/lib/pdf/save-pdf";
import { payloadOf } from "@/lib/share/client";
import { removeArchived, useArchive, type ArchivedPayslips } from "@/lib/archive-store";
import { useCloudSwitching } from "@/lib/cloud-sync";

/** "11. 19. 14:32" */
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export function RecordsClient() {
  const archive = useArchive();
  const switching = useCloudSwitching();
  const [month, setMonth] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [empId, setEmpId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [compare, setCompare] = useState(false);
  const pdf = useSavePdf();
  // 명세서 기재 기준(상시근로자 수·소득 구분). PDF도 화면과 같은 기준으로 만든다
  const settings = settingsStore.use();
  const roster = rosterStore.use();

  if (archive === null || switching) return <p className="text-muted-foreground">불러오는 중…</p>;
  if (archive.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>아직 저장된 명세서가 없어요</CardTitle>
          <CardDescription>급여대장을 올려 명세서로 변환하면 여기에 귀속월별로 쌓여요.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/upload">급여명세서 작성하러 가기</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  // 귀속월 목록(1월이 위, 12월이 아래). 처음에는 가장 최근 달을 연다
  const months = [...new Set(archive.map((a) => a.batch.payPeriod))].sort();
  const curMonth = month && months.includes(month) ? month : months[months.length - 1];
  const inMonth = archive.filter((a) => a.batch.payPeriod === curMonth);
  const cur: ArchivedPayslips = inMonth.find((a) => a.key === key) ?? inMonth[0];
  const keyword = q.trim();
  const employees = cur.batch.employees.filter((e) => !keyword || e.name.includes(keyword));
  const selected = employees.find((e) => e.id === empId) ?? employees[0] ?? null;

  // 나란히 비교: 같은 사업장의 바로 지난달 기록에서 같은 직원을 찾는다
  const prevPeriod = prevPeriodOf(cur.batch.payPeriod);
  const prevBatch = archive.find((a) => a.batch.payPeriod === prevPeriod && sameCompany(a.batch, cur.batch))?.batch;
  const prevEmployee = selected && prevBatch ? prevEmployeeOf(cur.batch, prevBatch, selected.id) : undefined;
  const comparing = compare && !!prevEmployee;

  /** 이 달 전체 또는 고른 직원 한 명을 PDF 파일로 저장 */
  const savePdf = (which: "all" | "one") => {
    const ctx = statementContextOf(settings, roster, cur.batch);
    const list = which === "all" ? cur.batch.employees : selected ? [selected] : [];
    if (list.length === 0) return;
    const fileName =
      which === "all"
        ? `${periodText(cur.batch.payPeriod)} 급여명세서_${cur.batch.companyName}_전체(보관용)`
        : `${periodText(cur.batch.payPeriod)} 급여명세서_${list[0].name}`;
    void pdf.save(fileName, list.map((e) => payloadOf(cur.batch, e, ctx.forEmployee(e))));
  };

  const monthTotal = (m: string) => archive.filter((a) => a.batch.payPeriod === m).reduce((n, a) => n + a.batch.employees.length, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
      {/* 월 목록 */}
      <ul className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible" aria-label="귀속월">
        {months.map((m) => (
          <li key={m} className="shrink-0">
            <button
              type="button"
              aria-current={m === curMonth ? "true" : undefined}
              onClick={() => {
                setMonth(m);
                setKey(null);
                setEmpId(null);
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                m === curMonth ? "border-neutral-900 bg-neutral-900 text-white" : "bg-white hover:bg-neutral-100"
              }`}
            >
              <span className="font-semibold">{periodText(m)}</span>
              <span className={`text-xs ${m === curMonth ? "text-neutral-300" : "text-muted-foreground"}`}>{monthTotal(m)}장</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="flex min-w-0 flex-col gap-6">
        {/* 사업장 */}
        {inMonth.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">사업장</span>
            {inMonth.map((a) => (
              <Button
                key={a.key}
                size="sm"
                variant={a.key === cur.key ? "default" : "outline"}
                onClick={() => {
                  setKey(a.key);
                  setEmpId(null);
                }}
              >
                {a.batch.companyName}
              </Button>
            ))}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardDescription>{periodText(cur.batch.payPeriod)} 급여명세서</CardDescription>
            <CardTitle className="text-xl">{cur.batch.companyName}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span>
              명세서 <b>{cur.batch.employees.length}</b>장
            </span>
            <span>
              실지급액 합계 <b>{won(cur.batch.employees.reduce((n, e) => n + e.netPay, 0))}</b>
            </span>
            <span className="text-muted-foreground">원본 {cur.batch.sourceFile}</span>
            <span className="text-muted-foreground">저장 {fmtTime(cur.savedAt)}</span>
            <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
              <Button size="sm" disabled={pdf.busy} onClick={() => savePdf("all")}>
                <FileDown /> {pdf.busy ? "PDF 만드는 중…" : `이 달 전체 PDF 저장 (${cur.batch.employees.length}명)`}
              </Button>
              <span className="text-xs text-muted-foreground">
                사장님 보관용이에요. 모든 직원의 급여가 담겨 있으니 직원에게 보내지 마세요.
              </span>
              {pdf.error && (
                <span role="alert" className="w-full text-xs text-destructive">
                  {pdf.error}
                </span>
              )}
              <PdfHint className="w-full" localOnly />
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => {
                if (window.confirm(`${cur.batch.companyName} ${periodText(cur.batch.payPeriod)} 기록을 삭제할까요?`)) {
                  removeArchived(cur.key);
                  setKey(null);
                  setEmpId(null);
                }
              }}
            >
              기록 삭제
            </Button>
          </CardContent>
        </Card>

        <div className={`grid gap-6 ${comparing ? "" : "xl:grid-cols-[320px_1fr]"}`}>
          <div className="flex flex-col gap-2">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="직원 이름 검색"
              className="rounded-lg border bg-white px-3 py-2 text-sm"
            />
            <ul className={`flex gap-2 ${comparing ? "flex-row flex-wrap" : "flex-col"}`}>
              {employees.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setEmpId(e.id)}
                    className={`flex ${comparing ? "" : "w-full"} items-center justify-between gap-2 rounded-lg border p-3 text-left ${
                      selected?.id === e.id ? "border-foreground bg-muted" : "bg-white hover:bg-neutral-50"
                    }`}
                  >
                    <span className="truncate font-medium">{e.name}</span>
                    <span className="shrink-0 tabular-nums">{won(e.netPay)}</span>
                  </button>
                </li>
              ))}
              {employees.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">해당하는 직원이 없어요.</li>}
            </ul>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            {selected && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">저장된 명세서 · {selected.name}</p>
                  <Button size="sm" variant="outline" className="ml-auto" disabled={pdf.busy} onClick={() => savePdf("one")}>
                    <FileDown /> 이 직원 PDF 저장
                  </Button>
                  {prevEmployee ? (
                    <Button size="sm" variant={comparing ? "default" : "outline"} aria-pressed={comparing} onClick={() => setCompare(!comparing)}>
                      {comparing ? "비교 닫기" : "지난달과 나란히 보기"}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{periodText(prevPeriod)} 명세서가 없어 비교할 수 없어요</span>
                  )}
                </div>
                {comparing && prevBatch && prevEmployee ? (
                  <CompareView cur={cur.batch} employee={selected} prev={prevBatch} prevEmployee={prevEmployee} />
                ) : (
                  <PayslipCard batch={cur.batch} employee={selected} />
                )}
              </>
            )}
          </div>
        </div>


        <p className="text-xs text-muted-foreground">
          기록은 이 브라우저에 저장돼요. 다른 기기에서도 보려면 저장소(Supabase) 연결이 필요해요.
        </p>
      </div>
    </div>
  );
}
