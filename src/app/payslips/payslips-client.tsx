"use client";
// 3단계: 명세서 변환 결과(직원별 목록 + 미리보기). 변환된 명세서는 급여명세서 관리(월별 기록)에 저장한다.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { statementContextOf } from "./payslip-card";
import { ChevronRight } from "lucide-react";
import { withFrom } from "@/components/common/return-bar";
import { rosterStore, settingsStore } from "@/lib/hr-store";
import { statementNotes } from "@/lib/wage-statement";
import { HeadcountInfo, StatementNotes } from "./statement-notes";
import { periodText, useReviewed, won } from "./use-reviewed";
import { archiveBatches } from "@/lib/archive-store";

function Guide({ title, text, href, button }: { title: string; text: string; href: string; button: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href={href}>{button}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function PayslipsClient() {
  const reviewed = useReviewed();
  // 변환된 명세서를 월별 기록에 저장한다 (같은 사업장·귀속월이면 최신 내용으로 덮어쓴다)
  const readyBatches = reviewed.status === "ready" ? reviewed.batches : null;
  const readyIssuable = reviewed.status === "ready" ? reviewed.issuable : null;
  useEffect(() => {
    if (readyBatches && readyIssuable) archiveBatches(readyBatches, readyIssuable);
  }, [readyBatches, readyIssuable]);
  const [batchIdx, setBatchIdx] = useState(0);
  const settings = settingsStore.use();
  const roster = rosterStore.use();

  if (reviewed.status === "loading") return <p className="text-muted-foreground">불러오는 중…</p>;
  if (reviewed.status === "no-file") {
    return (
      <Guide
        title="아직 명세서를 만들 파일이 없어요"
        text="급여대장을 올려 명세서로 변환한 뒤 확인·수정 화면에서 확인하면 여기서 명세서가 만들어져요."
        href="/upload"
        button="파일 올리러 가기"
      />
    );
  }
  const { batches, issuable, errorCount } = reviewed;
  const batch = batches[batchIdx] ?? batches[0];
  if (!batch || batch.employees.length === 0) return <p className="text-muted-foreground">명세서를 만들 직원이 없어요.</p>;

  // 명세서는 오류가 없는 직원이면 따로 확인하지 않아도 만들어진다. 확인·수정 화면에서 고친 값은 그대로 반영된다
  const ready = batch.employees.filter((e) => issuable.has(e.id));
  const blocked = batch.employees.length - ready.length;
  const total = ready.reduce((n, e) => n + e.netPay, 0);
  const ctx = statementContextOf(settings, roster, batch);
  const noted = batch.employees
    .filter((e) => issuable.has(e.id))
    .map((e) => ({ e, notes: statementNotes(e, ctx.forEmployee(e)) }))
    .filter((x) => x.notes.length > 0);

  return (
    <div className="flex flex-col gap-5 pb-28">
      {batches.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {batches.map((b, i) => (
            <Button key={b.id} size="sm" variant={b === batch ? "default" : "outline"} onClick={() => setBatchIdx(i)}>
              {b.companyName} · {b.payPeriod}
            </Button>
          ))}
        </div>
      )}

      {ready.length === 0 ? (
        <Guide
          title="명세서를 만들 수 있는 직원이 없어요"
          text={`${batch.companyName}의 직원 ${batch.employees.length}명 모두 오류가 남아 있어요. 확인·수정 화면에서 오류를 고치면 명세서가 만들어져요.`}
          href={withFrom("/review", "payslips")}
          button="담당자 확인·수정으로 가기"
        />
      ) : (
        <section className="flex flex-col gap-1 rounded-3xl bg-white px-6 py-7 shadow-sm ring-1 ring-neutral-200/70">
          <p className="text-sm text-muted-foreground">
            {periodText(batch.payPeriod)} · {batch.companyName}
          </p>
          <p className="text-2xl font-bold">명세서 {ready.length}장을 만들었어요</p>
          <p className="mt-1 text-sm text-muted-foreground">
            실지급액 합계 <b className="text-foreground">{won(total)}</b>
          </p>
        </section>
      )}

      {blocked > 0 && ready.length > 0 && (
        <Link href={withFrom("/review", "payslips")} className="rounded-2xl bg-amber-50 px-5 py-4 text-sm font-medium text-amber-950 ring-1 ring-amber-200">
          {errorCount > 0 ? `오류가 남은 직원 ${blocked}명은 명세서가 안 만들어졌어요 ›` : `${blocked}명은 명세서가 안 만들어졌어요 ›`}
        </Link>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-base font-bold">직원별 명세서</h2>
        <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-neutral-200/70">
          {batch.employees.map((e) => {
            const ok = issuable.has(e.id);
            const row = (
              <>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-base font-semibold">{e.name}</span>
                    {!ok && <Badge variant="destructive">오류</Badge>}
                  </span>
                  {!ok && <span className="text-xs text-muted-foreground">오류를 고치면 만들어져요</span>}
                </span>
                <span className="shrink-0 tabular-nums text-neutral-600">{won(e.netPay)}</span>
                {ok && <ChevronRight className="size-5 shrink-0 text-neutral-300" />}
              </>
            );
            return ok ? (
              <li key={e.id}>
                <Link href={`/p/${e.id}?preview=1&from=payslips`} className="flex items-center gap-3 px-6 py-5 hover:bg-neutral-50">
                  {row}
                </Link>
              </li>
            ) : (
              <li key={e.id} className="flex items-center gap-3 px-6 py-5 opacity-60">
                {row}
              </li>
            );
          })}
        </ul>
      </section>

      {noted.length > 0 && (
        <details className="rounded-2xl bg-white px-5 py-4 text-sm ring-1 ring-neutral-200/70">
          <summary className="cursor-pointer font-medium">담당자 확인 메모 {noted.length}명</summary>
          <div className="mt-3 flex flex-col gap-3">
            <HeadcountInfo batch={batch} from="payslips" />
            {noted.map(({ e }) => (
              <div key={e.id} className="flex flex-col gap-1">
                <p className="font-semibold">{e.name}</p>
                <StatementNotes employee={e} ctx={ctx.forEmployee(e)} />
              </div>
            ))}
          </div>
        </details>
      )}

      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 border-t bg-white/95 px-4 pb-5 pt-3 backdrop-blur">
        <Button asChild size="lg" className="h-14 w-full max-w-xl rounded-2xl text-base font-bold">
          <Link href="/send">직원에게 보내기</Link>
        </Button>
        <div className="flex gap-5 text-sm text-muted-foreground">
          <Link href={withFrom("/review", "payslips")} className="underline underline-offset-2">
            확인·수정
          </Link>
          <Link href={withFrom("/records", "payslips")} className="underline underline-offset-2">
            급여명세서 관리
          </Link>
        </div>
      </div>
    </div>
  );
}
