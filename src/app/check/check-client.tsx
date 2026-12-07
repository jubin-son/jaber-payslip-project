"use client";
// 업로드 직후 확인 결과 화면. 숫자가 안 맞는 직원이 있을 때만 온다 (없으면 바로 명세서 변환으로 간다).
// 사장님은 급여대장을 직접 만들지 않아서 내용을 모르므로, 고치게 하지 않고 세무사·노무사에게 보낼 문자·메일을 보여 준다.
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InquiryDialog } from "@/app/review/review-client";
import { useEffect, useState } from "react";
import { useReviewed } from "@/app/payslips/use-reviewed";
import { useParseResult } from "@/lib/store";
import { resetReview, signatureOf, useReviewState } from "@/app/review/review-store";
import { FixList, NumberRow, askText, fixKey, fixesOf } from "./fixes";
import { withFrom } from "@/components/common/return-bar";
import { numberProblems } from "@/lib/accountant-mail";
import { companyOf, settingsStore, useOwner } from "@/lib/hr-store";
import type { PayrollBatch } from "@/types/payroll";

function AskBlock({ batch, extras }: { batch: PayrollBatch; extras: string[] }) {
  const settings = settingsStore.use();
  const owner = useOwner();
  const company = companyOf(settings, batch.companyCode);
  const writer = company?.payrollWriter === "노무사" ? "노무사" : "세무사";
  return (
    <InquiryDialog
      inline
      key={`${batch.id}:${extras.join("|")}`}
      batch={batch}
      extras={extras}
      writer={writer}
      office={company?.payrollOffice}
      initialEmail={company?.payrollEmail ?? ""}
      initialPhone={company?.payrollPhone ?? ""}
      ownerName={company?.owner ?? owner?.company.owner}
      companyCode={batch.companyCode}
    />
  );
}

export function CheckClient() {
  const reviewed = useReviewed();
  const result = useParseResult();
  const state = useReviewState();
  // 여기서 고친 값을 저장할 사본이 없으면 만든다 (확인·수정 화면과 같은 저장소를 쓴다)
  useEffect(() => {
    if (result && (!state || state.signature !== signatureOf(result))) resetReview(result);
  }, [result, state]);
  // '잘 모르겠어요'를 누른 항목 (세무사 문의 글에 들어간다). 이 탭 안에서만, 같은 파일일 때만 남긴다
  const sig = reviewed.status === "ready" ? reviewed.signature : "";
  const [asked, setAsked] = useState<string[]>([]);
  useEffect(() => {
    if (!sig) return;
    try {
      const raw = JSON.parse(sessionStorage.getItem("jaber.check.asked.v1") ?? "null") as { sig: string; keys: string[] } | null;
      setAsked(raw && raw.sig === sig ? raw.keys : []);
    } catch {
      setAsked([]);
    }
  }, [sig]);
  function ask(key: string) {
    const keys = [...new Set([...asked, key])];
    setAsked(keys);
    sessionStorage.setItem("jaber.check.asked.v1", JSON.stringify({ sig, keys }));
  }
  if (reviewed.status === "loading") return <p className="text-muted-foreground">불러오는 중…</p>;
  if (reviewed.status === "no-file") {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-muted-foreground">확인할 급여대장이 아직 없어요.</p>
        <Button asChild>
          <Link href="/upload">파일 올리러 가기</Link>
        </Button>
      </div>
    );
  }

  const all = reviewed.batches.map((b) => ({ b, fixes: fixesOf(b) }));
  const asks = all
    .map(({ b, fixes }) => ({ b, rows: numberProblems(b), extras: fixes.filter((f) => asked.includes(fixKey(f))).map(askText) }))
    .filter((x) => x.rows.length > 0 || x.extras.length > 0);
  const fixes = all.flatMap((x) => x.fixes).filter((f) => !asked.includes(fixKey(f)));
  const hasRows = asks.some((a) => a.rows.length > 0);
  if (asks.length === 0 && fixes.length > 0) {
    return (
      <div className="flex flex-col gap-6">
        <FixList fixes={fixes} onAsk={(f) => ask(fixKey(f))} />
        <div className="flex justify-end border-t pt-4">
          <Button asChild size="lg">
            <Link href="/payslips">
              다음: 명세서 보기 <ArrowRight />
            </Link>
          </Button>
        </div>
      </div>
    );
  }
  if (asks.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-3xl bg-white px-6 py-12 text-center ring-1 ring-neutral-200/70">
        <span className="flex size-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <CheckCircle2 className="size-9" />
        </span>
        <p className="text-xl font-bold">문제 없어요</p>
        <Button asChild size="lg">
          <Link href="/payslips">
            다음: 명세서 보기 <ArrowRight />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <FixList fixes={fixes} onAsk={(f) => ask(fixKey(f))} />
      {/* 어느 직원의 무엇이 안 맞는지: 한 줄씩만 (자세한 내용은 아래 보낼 글에 들어 있다) */}
      {hasRows && (
        <ul className="flex flex-col divide-y divide-amber-200/70 overflow-hidden rounded-2xl bg-amber-50 ring-1 ring-amber-200">
          {asks.flatMap(({ rows }) => rows.map(({ e, issues }) => <NumberRow key={e.id} e={e} issues={issues} batches={reviewed.batches} />))}
        </ul>
      )}

      {asks.map(({ b, extras }) => (
        <AskBlock key={b.id} batch={b} extras={extras} />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild>
          <Link href={withFrom("/review", "check")}>직접 확인·수정하기</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/payslips">
            이 직원은 빼고 다음 <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
