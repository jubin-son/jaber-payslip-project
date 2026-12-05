"use client";
// 확인·수정 화면의 'AI 예측': 숫자가 안 맞는 직원의 원래 금액을 Gemini가 짐작한다 (api/ai-guess).
// 규칙으로 찾는 '원인 추정'(mismatch-hints) 아래에 붙는다. 예측만 보여 주고 금액은 고치지 않는다.
// 어차피 세무사·노무사에게 다시 확인을 요청하므로 정확하지 않아도 된다. 근거로 쓸 단서만 준다.
// 보내는 내용: 항목 이름·금액·합계·검산 메시지·지난달/다른 직원 금액. 이름·사번·생년월일·연락처는 보내지 않는다.
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { HintContext, MismatchCase } from "@/lib/parser/mismatch-hints";
import type { EmployeePay, PayItem } from "@/types/payroll";
import type { AiGuessResult } from "@/app/api/ai-guess/route";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

const items = (prefix: "earnings" | "deductions", xs: PayItem[]) =>
  xs.map((it, i) => `  ${prefix}.${i} ${it.label}(${it.category}${it.taxFree ? ", 비과세" : ""}): ${it.amount}`).join("\n");

const brief = (e: EmployeePay) =>
  [
    `지급: ${e.earnings.map((it) => `${it.label} ${it.amount}`).join(", ") || "없음"}`,
    `공제: ${e.deductions.map((it) => `${it.label} ${it.amount}`).join(", ") || "없음"}`,
    `지급합계 ${e.totalEarnings} / 공제합계 ${e.totalDeductions} / 실지급액 ${e.netPay}`,
  ].join("\n  ");

/** Gemini에 보낼 글. 개인을 알아볼 정보는 넣지 않는다 */
export function guessInputOf(e: EmployeePay, ctx: HintContext, cases: MismatchCase[]): string {
  const w = e.workInfo;
  const lines = [
    `[이 직원] 근로형태 ${e.employmentType ?? "모름"}${w?.hourlyWage ? `, 시급 ${w.hourlyWage}` : ""}${w?.workHours ? `, 근로 ${w.workHours}시간` : ""}${w?.workDays ? `, 근무 ${w.workDays}일` : ""}`,
    `지급 항목:\n${items("earnings", e.earnings) || "  없음"}`,
    `공제 항목:\n${items("deductions", e.deductions) || "  없음"}`,
    `totalEarnings(원본 지급합계) ${e.totalEarnings} · 항목 합 ${e.earnings.reduce((n, x) => n + x.amount, 0)}`,
    `totalDeductions(원본 공제합계) ${e.totalDeductions} · 항목 합 ${e.deductions.reduce((n, x) => n + x.amount, 0)}`,
    `netPay(원본 실지급액) ${e.netPay} · 지급합계−공제합계 ${e.totalEarnings - e.totalDeductions}`,
    `\n[검산 결과]\n${e.issues.map((i) => `- ${i.level === "error" ? "오류" : "경고"}: ${i.message}`).join("\n") || "- 없음"}`,
  ];
  const ruleHints = cases.flatMap((c) => [`- ${c.title}`, ...c.hints.map((h) => `  · 규칙 추정(${h.confidence}): ${h.text}`)]);
  if (ruleHints.length) lines.push(`\n[규칙으로 찾은 단서]\n${ruleHints.join("\n")}`);
  if (ctx.past.length) lines.push(`\n[같은 직원 다른 달]\n${ctx.past.slice(-2).map((p) => `- ${p.period}\n  ${brief(p.e)}`).join("\n")}`);
  if (ctx.peers.length) lines.push(`\n[같은 달 다른 직원 (최대 4명)]\n${ctx.peers.slice(0, 4).map((p, i) => `- 직원${i + 1} (${p.employmentType ?? "모름"})\n  ${brief(p)}`).join("\n")}`);
  return lines.join("\n");
}

// 같은 내용은 다시 묻지 않는다 (직원을 오가거나 화면을 다시 그려도 한 번만)
const cache = new Map<string, Promise<AiGuessResult>>();

function fetchGuess(input: string): Promise<AiGuessResult> {
  let p = cache.get(input);
  if (!p) {
    p = fetch("/api/ai-guess", { method: "POST", headers: { "Content-Type": "text/plain" }, body: input }).then(async (res) => {
      if (!res.ok) throw new Error(res.status === 501 ? "준비 중" : await res.text());
      return (await res.json()) as AiGuessResult;
    });
    p.catch(() => cache.delete(input)); // 실패는 다시 시도할 수 있게
    cache.set(input, p);
  }
  return p;
}

const CONF: Record<string, string> = {
  높음: "bg-violet-600 text-white",
  보통: "bg-violet-100 text-violet-800",
  낮음: "bg-neutral-100 text-neutral-600",
};

type State = { input: string; status: "loading" } | { input: string; status: "done"; result: AiGuessResult } | { input: string; status: "error"; message: string };

export function AiGuessBox({
  e,
  ctx,
  cases,
  onPick,
}: {
  e: EmployeePay;
  ctx: HintContext;
  cases: MismatchCase[];
  /** 칸 보기: 그 칸을 표에서 강조하고 원본 위치를 보여 준다 */
  onPick: (field: string) => void;
}) {
  const input = guessInputOf(e, ctx, cases);
  const [state, setState] = useState<State | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchGuess(input).then(
      (result) => alive && setState({ input, status: "done", result }),
      (err: Error) => alive && setState({ input, status: "error", message: err.message }),
    );
    return () => {
      alive = false;
    };
  }, [input, retry]);

  const cur: State = state?.input === input ? state : { input, status: "loading" };
  // 키가 없는 곳(로컬에서 .env.local을 안 채움)에서는 아무것도 보이지 않게 한다
  if (cur.status === "error" && cur.message === "준비 중") return null;

  return (
    <section aria-label="AI 예측" className="flex flex-col gap-2.5 rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm">
      <h3 className="flex flex-wrap items-center gap-1.5 font-semibold text-violet-900">
        <Sparkles aria-hidden className="size-4 shrink-0" />
        AI 예측
        <span className="text-xs font-normal text-violet-900/70">· 원래 금액이 얼마였을지 AI가 짐작했어요. 세무사·노무사 확인 전 참고용이에요</span>
      </h3>

      {cur.status === "loading" && <p className="text-muted-foreground">AI가 금액을 살펴보는 중…</p>}

      {cur.status === "error" && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <span>AI 예측을 받지 못했어요.</span>
          <Button size="xs" variant="outline" onClick={() => setRetry((n) => n + 1)}>
            다시 시도
          </Button>
        </div>
      )}

      {cur.status === "done" &&
        (cur.result.guesses.length === 0 ? (
          <p className="text-muted-foreground">{cur.result.summary || "AI도 원인을 짐작하지 못했어요. 원본 파일을 직접 확인해 주세요."}</p>
        ) : (
          <>
            {cur.result.summary && <p>{cur.result.summary}</p>}
            <ol className="flex flex-col gap-2">
              {cur.result.guesses.map((g, n) => (
                <li key={n} className="flex flex-col gap-1 rounded-lg bg-white px-3 py-2.5 ring-1 ring-violet-100">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 text-xs font-medium leading-5 ${CONF[g.confidence] ?? CONF.낮음}`}>가능성 {g.confidence}</span>
                    <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => onPick(g.field)}>
                      {g.label}
                    </button>
                    <span className="tabular-nums">
                      <span className="text-muted-foreground line-through">{won(g.current)}</span> → <b>{won(g.predicted)}</b>
                    </span>
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{g.reason}</span>
                </li>
              ))}
            </ol>
          </>
        ))}
      <p className="text-xs text-muted-foreground">AI 짐작이라 틀릴 수 있어요. 금액은 바꾸지 않았어요. 고칠 때는 세무사·노무사에게 확인한 값으로 고쳐 주세요.</p>
    </section>
  );
}
