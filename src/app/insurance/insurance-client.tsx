"use client";
// 4대보험 신고 할 일: 월별 명세서 기록에서 입사자·퇴사자를 찾아 신고 기한 순으로 보여 주고, 신고했으면 체크한다.
import Link from "next/link";
import { CheckCircle2, Circle, ExternalLink, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useArchive } from "@/lib/archive-store";
import { useCloudSwitching } from "@/lib/cloud-sync";
import { toggleInsuranceDone, useInsuranceDone } from "@/lib/insurance-done-store";
import { daysLeft, insuranceTasks, type InsuranceTask } from "@/lib/insurance-tasks";

/** "YYYY-MM-DD" (이 브라우저의 날짜, 한국이면 한국 날짜). 기본은 오늘 */
function todayText(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "2026-08-15" → "8월 15일" */
const dateText = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

const KIND_STYLE: Record<InsuranceTask["kind"], string> = {
  취득: "bg-indigo-50 text-indigo-700",
  상실: "bg-rose-50 text-rose-700",
};

function DueTag({ days }: { days: number }) {
  if (days < 0) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">기한 {-days}일 지남</span>;
  if (days === 0) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">오늘까지</span>;
  if (days <= 7) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">D-{days}</span>;
  return <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">D-{days}</span>;
}

export function InsuranceClient() {
  const archive = useArchive();
  const switching = useCloudSwitching();
  const done = useInsuranceDone();
  if (archive === null || done === null || switching) return <p className="text-muted-foreground">불러오는 중…</p>;

  const tasks = insuranceTasks(archive.map((a) => a.batch));
  if (tasks.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>신고할 일이 없어요</CardTitle>
          <CardDescription>
            명세서 기록에서 새로 들어오거나 빠진 직원이 없어요. 두 달 이상 명세서를 만들면 달마다 비교해 여기에 모아 드려요.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/records">월별 명세서 기록 보기</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const today = todayText();
  const todo = tasks.filter((t) => !done[t.id]);
  const finished = tasks.filter((t) => done[t.id]);
  const overdue = todo.filter((t) => daysLeft(t.deadline, today) < 0).length;
  const soon = todo.filter((t) => {
    const d = daysLeft(t.deadline, today);
    return d >= 0 && d <= 7;
  }).length;

  const row = (t: InsuranceTask) => {
    const isDone = Boolean(done[t.id]);
    return (
      <li key={t.id} className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${KIND_STYLE[t.kind]}`}>{t.kind} 신고</span>
            <span className={`font-semibold ${isDone ? "text-neutral-400 line-through" : ""}`}>{t.name}</span>
            <span className="text-xs text-neutral-500">{t.companyName}</span>
            {t.employmentType && <span className="text-xs text-neutral-400">{t.employmentType}</span>}
          </div>
          <p className="mt-1 text-sm text-neutral-600">{t.reason}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
          <div className="flex flex-col gap-0.5 sm:items-end">
            <span className="text-sm font-medium text-neutral-700">
              {t.healthDeadline ? `건강보험 ${t.approx ? "늦어도 " : ""}${dateText(t.healthDeadline)}까지` : `${dateText(t.deadline)}까지`}
            </span>
            {t.healthDeadline && <span className="text-xs text-neutral-500">연금·고용·산재 {dateText(t.otherDeadline)}까지</span>}
          </div>
          {isDone ? (
            <span className="text-xs text-emerald-700">{/* 끝낸 시각은 세계 표준시(UTC)로 저장돼 있어서, 앞 10글자를 그대로 쓰면 한국 아침 9시 전에는 전날로 보인다 */}
            {dateText(todayText(new Date(done[t.id])))} 신고함</span>
          ) : (
            <DueTag days={daysLeft(t.deadline, today)} />
          )}
        </div>
        <Button
          type="button"
          variant={isDone ? "outline" : "default"}
          size="sm"
          aria-pressed={isDone}
          onClick={() => toggleInsuranceDone(t.id)}
          className="shrink-0"
        >
          {isDone ? <CheckCircle2 className="size-4" /> : <Circle className="size-4" />}
          {isDone ? "신고함" : "신고했어요"}
        </Button>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 요약 */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Summary label="남은 신고" value={todo.length} tone="text-neutral-900" />
        <Summary label="기한 지남" value={overdue} tone={overdue > 0 ? "text-red-600" : "text-neutral-900"} />
        <Summary label="7일 안에 기한" value={soon} tone={soon > 0 ? "text-amber-600" : "text-neutral-900"} />
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-indigo-50 px-5 py-3 text-sm text-indigo-900">
        <ShieldCheck className="size-4 shrink-0" />
        4대보험 취득·상실 신고는 4대사회보험 정보연계센터에서 한 번에 할 수 있어요. 한 번에 할 때는 가장 빠른 건강보험 기한에 맞추세요.
        <a href="https://www.4insure.or.kr" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
          바로가기 <ExternalLink className="size-3.5" />
        </a>
      </p>

      <section aria-label="남은 신고">
        <h2 className="mb-3 text-lg font-bold">남은 신고 {todo.length}건</h2>
        {todo.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="size-4" /> 모든 신고를 마쳤어요.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">{todo.map(row)}</ul>
        )}
      </section>

      {finished.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-neutral-600">신고한 일 {finished.length}건 보기</summary>
          <ul className="mt-3 flex flex-col gap-2">{finished.map(row)}</ul>
        </details>
      )}

      <p className="text-xs leading-relaxed text-neutral-500">
        &lsquo;늦어도&rsquo;가 붙은 날짜는 입사일이나 퇴사일을 몰라서 그 달 말일로 보고 잡은 기한이에요. 실제 날짜가 더 이르면 건강보험 기한도 더 빨라지고, 퇴사일이 다음
        달이면 기한도 늦어져요. 오류가 있어 명세서를 만들지 못한 직원은 기록에 없어서 빠진 직원으로 보일 수 있어요.
      </p>
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white px-5 py-4">
      <p className="text-sm text-neutral-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}건</p>
    </div>
  );
}
