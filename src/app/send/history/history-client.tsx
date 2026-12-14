"use client";
// 발송 관리 > 발송 결과·재발송: 발송(시연) 기록과 열람 기록을 사업장·귀속월별로 모아 보고, 보낸 곳으로 다시 보낸다. 처음 보내는 일은 '발송하기'에서 한다.
// 발송 기록은 send-store(sessionStorage)에 있어서 같은 브라우저 탭 안에서만 남는다. 다른 기기에서 연 기록은 Supabase에서 받아 합친다(useRemoteOpens).
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { periodText, useReviewed } from "@/app/payslips/use-reviewed";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";
import { rosterStore } from "@/lib/hr-store";
import { CHANNEL_LABEL, maskEmail, maskPhone, secretNote, unsentReason, type Channel } from "../channels";
import { recordSent, useSendState } from "../send-store";
import { useRemoteInquiries, useRemoteOpens } from "@/lib/share/client";
import { markInquiryDone, useInquiryState } from "../inquiry-store";
import { Check, MessageCircleQuestion } from "lucide-react";

const CHANNELS: Channel[] = ["kakao", "mail"];

/** "11. 19. 14:32" */
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

type Filter = "all" | "unopened" | "unsent";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "unopened", label: "미열람" },
  { value: "unsent", label: "아직 안 보냄" },
];

type Row = {
  batch: PayrollBatch;
  e: EmployeePay;
  sent: Partial<Record<Channel, string>>;
  /** 채널별 보낸 횟수 */
  counts: Partial<Record<Channel, number>>;
  firstSent?: string;
  opened?: string;
};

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

export function HistoryClient() {
  const reviewed = useReviewed();
  const sendState = useSendState();
  const [filter, setFilter] = useState<Filter>("all");
  const [resending, setResending] = useState(false);
  const roster = rosterStore.use();
  const remoteOpens = useRemoteOpens(sendState?.shares);
  const remoteInquiries = useRemoteInquiries(sendState?.shares);
  const local = useInquiryState(reviewed.status === "ready" ? reviewed.signature : undefined);

  if (reviewed.status === "loading") return <p className="text-muted-foreground">불러오는 중…</p>;
  if (reviewed.status !== "ready") {
    return (
      <Guide
        title="아직 보낸 명세서가 없어요"
        text="급여명세서를 작성해 발송하면, 여기서 받은 사람과 열람 여부를 볼 수 있어요."
        href="/upload"
        button="급여명세서 만들러 가기"
      />
    );
  }

  const { batches, issuable, signature } = reviewed;
  const same = sendState && sendState.signature === signature;
  const records = same ? sendState.records : {};
  // 같은 브라우저에서 연 기록 + 다른 기기에서 연 기록(서버)
  const opens: Record<string, { at: string }> = { ...(same ? (sendState.opens ?? {}) : {}) };
  if (same) for (const [id, at] of Object.entries(remoteOpens)) opens[id] ??= { at };

  // 발송 대상(오류가 없는 직원)만 센다
  const rows: Row[] = batches.flatMap((batch) =>
    batch.employees
      .filter((e) => issuable.has(e.id))
      .map((e) => {
        const sent: Row["sent"] = {};
        const counts: Row["counts"] = {};
        for (const c of CHANNELS) {
          const rec = records[e.id]?.[c];
          if (rec) {
            sent[c] = rec.at;
            counts[c] = rec.count ?? 1;
          }
        }
        const times = Object.values(sent).sort();
        return { batch, e, sent, counts, firstSent: times[0], opened: opens[e.id]?.at };
      }),
  );
  const sentRows = rows.filter((r) => r.firstSent);
  const openedRows = sentRows.filter((r) => r.opened);
  const shown = rows.filter((r) => (filter === "unopened" ? r.firstSent && !r.opened : filter === "unsent" ? !r.firstSent : true));
  const countOf = (f: Filter) => (f === "unopened" ? sentRows.length - openedRows.length : f === "unsent" ? rows.length - sentRows.length : rows.length);
  const unopenedRows = sentRows.filter((r) => !r.opened);

  /** 이미 보낸 채널로 다시 보낸다 (시연: 실제 발송 대신 잠깐 기다렸다가 기록한다) */
  function resend(targets: Row[]) {
    const items = targets.flatMap((r) => CHANNELS.filter((c) => r.sent[c]).map((c) => ({ employeeId: r.e.id, channel: c })));
    if (items.length === 0 || resending) return;
    setResending(true);
    setTimeout(() => {
      recordSent(signature, items);
      setResending(false);
    }, 700);
  }
  // 직원 문의: 같은 브라우저에서 보낸 것 + 다른 기기에서 보낸 것(서버). 확인 안 한 것 먼저, 그 안에서는 최근 것부터
  const rowOf = new Map(rows.map((r) => [r.e.id, r]));
  const inquiries = [...local.inquiries, ...(same ? remoteInquiries : [])]
    .filter((q) => rowOf.has(q.employeeId))
    .map((q) => ({ ...q, row: rowOf.get(q.employeeId)!, done: local.done.has(q.id) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.at.localeCompare(a.at));
  const inquiryCount = (employeeId: string) => inquiries.filter((q) => q.employeeId === employeeId && !q.done).length;

  const rate = sentRows.length ? Math.round((openedRows.length / sentRows.length) * 100) : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="발송 대상" value={`${rows.length}명`} sub={`${batches.length}개 사업장·귀속월`} />
        <Stat label="발송 완료" value={`${sentRows.length}명`} sub={`대상 중 ${rows.length - sentRows.length}명 남음`} />
        <Stat label="열람" value={`${openedRows.length}명`} sub={sentRows.length ? `열람률 ${rate}%` : "발송 후 표시돼요"} />
        <Stat label="미열람" value={`${sentRows.length - openedRows.length}명`} warn={sentRows.length - openedRows.length > 0} />
      </div>

      <Inquiries list={inquiries} signature={signature} />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <CardTitle className="text-lg">직원별 발송 결과</CardTitle>
              <CardDescription>열람 시각은 직원이 명세서 링크를 처음 연 때예요. 담당자가 미리보기로 연 것은 세지 않아요. 재발송은 이미 보낸 곳(알림톡·메일)으로 다시 보내요.</CardDescription>
            </div>
            <Button size="sm" disabled={unopenedRows.length === 0 || resending} onClick={() => resend(unopenedRows)}>
              {resending ? "재발송 중…" : `미열람 ${unopenedRows.length}명 재발송 (시연)`}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div role="tablist" aria-label="현황 거르기" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <Button key={f.value} role="tab" aria-selected={filter === f.value} size="sm" variant={filter === f.value ? "default" : "outline"} onClick={() => setFilter(f.value)}>
                {f.label} {countOf(f.value)}
              </Button>
            ))}
          </div>
          {/* 휴대폰: 직원마다 카드 한 장 */}
          <ul className="flex flex-col gap-2 md:hidden">
            {shown.map((row) => {
              const { batch, e, sent, counts, firstSent, opened } = row;
              return (
                <li key={e.id} className="flex flex-col gap-2 rounded-xl border p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium">
                        {e.name}
                        <InquiryBadge count={inquiryCount(e.id)} />
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {batch.companyName} · {periodText(batch.payPeriod)}
                      </span>
                    </div>
                    <Button size="sm" variant="outline" className="shrink-0" disabled={!firstSent || resending} onClick={() => resend([row])}>
                      재발송
                    </Button>
                  </div>
                  {!firstSent && <Unsent e={e} roster={roster} />}
                  {firstSent && <SecretWarn note={secretNote(e, roster)} />}
                  <p className="text-xs text-muted-foreground">
                    {e.match?.status === "matched" ? `${maskPhone(e.match.phone)} · ${maskEmail(e.match.email)}` : "연락처 없음"}
                  </p>
                  <dl className="grid grid-cols-3 gap-2 rounded-lg bg-neutral-50 p-2 text-xs">
                    {CHANNELS.map((c) => (
                      <div key={c} className="flex flex-col gap-0.5">
                        <dt className="text-muted-foreground">{CHANNEL_LABEL[c]}</dt>
                        <dd className="tabular-nums">
                          {sent[c] ? fmtTime(sent[c]!) : "-"}
                          {sent[c] && (counts[c] ?? 1) > 1 && <span className="text-muted-foreground"> ({counts[c]}회)</span>}
                        </dd>
                      </div>
                    ))}
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-muted-foreground">열람</dt>
                      <dd>
                        {opened ? (
                          <span className="text-emerald-700">✓ {fmtTime(opened)}</span>
                        ) : firstSent ? (
                          <span className="text-amber-700">미열람</span>
                        ) : (
                          <span className="text-muted-foreground">미발송</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
            {shown.length === 0 && <li className="rounded-xl border px-3 py-8 text-center text-sm text-muted-foreground">해당하는 직원이 없어요.</li>}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border md:block">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">사업장 · 귀속월</th>
                  <th className="px-3 py-2 font-medium">이름</th>
                  <th className="px-3 py-2 font-medium">받는 곳</th>
                  {CHANNELS.map((c) => (
                    <th key={c} className="px-3 py-2 font-medium">
                      {CHANNEL_LABEL[c]} 발송
                    </th>
                  ))}
                  <th className="px-3 py-2 font-medium">열람</th>
                  <th className="px-3 py-2 font-medium">재발송</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const { batch, e, sent, counts, firstSent, opened } = row;
                  return (
                  <tr key={e.id} className="border-t">
                    <td className="px-3 py-2 text-muted-foreground">
                      {batch.companyName} · {periodText(batch.payPeriod)}
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {e.name}
                      <InquiryBadge count={inquiryCount(e.id)} />
                      {!firstSent && <Unsent e={e} roster={roster} />}
                      {firstSent && <SecretWarn note={secretNote(e, roster)} />}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {e.match?.status === "matched" ? `${maskPhone(e.match.phone)} · ${maskEmail(e.match.email)}` : "연락처 없음"}
                    </td>
                    {CHANNELS.map((c) => (
                      <td key={c} className="px-3 py-2 tabular-nums">
                        {sent[c] ? (
                          <>
                            {fmtTime(sent[c]!)}
                            {(counts[c] ?? 1) > 1 && <span className="ml-1 text-xs text-muted-foreground">({counts[c]}회)</span>}
                          </>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2 whitespace-nowrap">
                      {opened ? (
                        <span className="text-emerald-700">✓ {fmtTime(opened)}</span>
                      ) : firstSent ? (
                        <span className="text-amber-700">미열람</span>
                      ) : (
                        <span className="text-muted-foreground">미발송</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Button size="sm" variant="outline" disabled={!firstSent || resending} onClick={() => resend([row])}>
                        재발송
                      </Button>
                    </td>
                  </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                      해당하는 직원이 없어요.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-xs text-muted-foreground">시연이라 실제 알림톡·메일은 나가지 않아요. 직원이 휴대폰 등 다른 기기에서 명세서를 열면 저장소(Supabase)를 통해 여기에 열람으로 표시돼요. 발송 기록은 이 브라우저 탭 안에만 남아요.</p>
        <Button asChild>
          <Link href="/send">명세서 발송하러 가기 →</Link>
        </Button>
      </div>
    </div>
  );
}

/** 이미 보낸 직원에게 열람 비밀번호로 쓸 생년월일이 없을 때의 안내 */
function SecretWarn({ note }: { note: ReturnType<typeof secretNote> }) {
  if (!note) return null;
  return (
    <div
      className={`mt-1 flex min-w-[220px] flex-col gap-0.5 rounded-md px-2 py-1.5 text-xs font-normal ${
        note.blocked ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"
      }`}
    >
      <span className="font-medium">열람 비밀번호 정보 없음</span>
      <span>
        {note.message}{" "}
        <Link href="/employees" className="font-semibold underline underline-offset-2">
          임직원 관리로 가기
        </Link>
      </span>
    </div>
  );
}

/** 미발송 사유와, 연락처가 없을 때 추가하러 가는 안내 */
function Unsent({ e, roster }: { e: EmployeePay; roster: Parameters<typeof unsentReason>[1] }) {
  const r = unsentReason(e, roster);
  return (
    <div className="mt-1 flex min-w-[220px] flex-col gap-0.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs font-normal text-amber-900">
      <span className="font-medium">미발송 사유</span>
      {r.reasons.map((x) => (
        <span key={x}>· {x}</span>
      ))}
      {r.guide && (
        <span className="text-amber-800">
          {r.guide}{" "}
          {r.fixHref && (
            <Link href={r.fixHref} className="font-semibold underline underline-offset-2">
              {r.fixHref === "/send" ? "발송하러 가기" : "임직원 관리로 가기"}
            </Link>
          )}
        </span>
      )}
    </div>
  );
}

function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border bg-white px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`text-xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

function InquiryBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <a href="#inquiries" className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100">
      <MessageCircleQuestion className="size-3" /> 문의 {count}
    </a>
  );
}

type InquiryItem = { id: string; items: string[]; message: string; at: string; row: Row; done: boolean };

/** 직원이 명세서를 보다가 보낸 문의. 담당자가 확인하면 '확인함'으로 표시해 아래로 내린다 */
function Inquiries({ list, signature }: { list: InquiryItem[]; signature: string }) {
  const open = list.filter((q) => !q.done).length;
  return (
    <Card id="inquiries" className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          직원 문의
          {open > 0 && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">확인 안 함 {open}</span>}
        </CardTitle>
        <CardDescription>직원이 명세서 아래 &lsquo;급여 담당자에게 문의하기&rsquo;로 보낸 내용이에요. 답은 직원에게 따로 연락해 주세요.</CardDescription>
      </CardHeader>
      <CardContent>
        {list.length === 0 ? (
          <p className="rounded-xl bg-neutral-50 px-4 py-6 text-center text-sm text-muted-foreground">아직 온 문의가 없어요.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((q) => (
              <li key={q.id} className={`flex flex-col gap-2 rounded-xl border p-3 text-sm ${q.done ? "bg-neutral-50 text-muted-foreground" : "bg-white"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className={`font-medium ${q.done ? "" : "text-foreground"}`}>{q.row.e.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {q.row.batch.companyName} · {periodText(q.row.batch.payPeriod)} 명세서 · {fmtTime(q.at)}
                    </span>
                  </div>
                  <Button size="sm" variant={q.done ? "ghost" : "outline"} className="shrink-0" onClick={() => markInquiryDone(signature, q.id, !q.done)}>
                    {q.done ? "다시 표시" : <><Check className="size-4" /> 확인함</>}
                  </Button>
                </div>
                {q.items.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {q.items.map((it) => (
                      <span key={it} className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-700">
                        {it}
                      </span>
                    ))}
                  </div>
                )}
                {q.message && <p className="whitespace-pre-wrap break-words">{q.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
