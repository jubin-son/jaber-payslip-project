"use client";
// 업로드 직후 확인 결과 화면. 숫자가 안 맞는 직원이 있을 때만 온다 (없으면 바로 명세서 변환으로 간다).
// 사장님은 급여대장을 직접 만들지 않아서 내용을 모르므로, 고치게 하지 않고 세무사·노무사에게 보낼 문자·메일을 보여 준다.
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InquiryDialog } from "@/app/review/review-client";
import { useReviewed } from "@/app/payslips/use-reviewed";
import { briefIssue, numberProblems } from "@/lib/accountant-mail";
import { companyOf, settingsStore, useOwner } from "@/lib/hr-store";
import type { PayrollBatch } from "@/types/payroll";

function AskBlock({ batch }: { batch: PayrollBatch }) {
  const settings = settingsStore.use();
  const owner = useOwner();
  const company = companyOf(settings, batch.companyCode);
  const writer = company?.payrollWriter === "노무사" ? "노무사" : "세무사";
  return (
    <InquiryDialog
      inline
      key={batch.id}
      batch={batch}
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

  const asks = reviewed.batches.map((b) => ({ b, rows: numberProblems(b) })).filter((x) => x.rows.length > 0);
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
      {/* 어느 직원의 무엇이 안 맞는지: 한 줄씩만 (자세한 내용은 아래 보낼 글에 들어 있다) */}
      <ul className="flex flex-col divide-y divide-amber-200/70 overflow-hidden rounded-2xl bg-amber-50 ring-1 ring-amber-200">
        {asks.flatMap(({ rows }) =>
          rows.map(({ e, issues }) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-3.5">
              <span className="font-semibold text-amber-950">{e.name}</span>
              <span className="text-sm text-amber-900">{issues.map((i) => briefIssue(e, i)).join(" · ")}</span>
            </li>
          )),
        )}
      </ul>

      {asks.map(({ b }) => (
        <AskBlock key={b.id} batch={b} />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild>
          <Link href="/review">직접 확인·수정하기</Link>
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
