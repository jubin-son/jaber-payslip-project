"use client";
// 발송 관리 > 발송하기: 발송 화면 (시연 수준). 오류가 없는 직원이 대상이 된다.
// 실제로 알림톡·메일을 보내지는 않고, '보낸 것으로 기록'만 남긴다.
import Link from "next/link";
import { withFrom } from "@/components/common/return-bar";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dateText, periodText, useReviewed } from "@/app/payslips/use-reviewed";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";
import { rosterStore, settingsStore } from "@/lib/hr-store";
import { useArchive } from "@/lib/archive-store";
import { useInsuranceDone } from "@/lib/insurance-done-store";
import { insuranceTasks } from "@/lib/insurance-tasks";
import { statementContextOf } from "@/app/payslips/payslip-card";
import { newShareId, payloadOf, publishShares, useRemoteOpens, type PublishItem } from "@/lib/share/client";
import { availability, CHANNEL_LABEL, defaultPick, maskEmail, maskPhone, secretNote, unsentReason, type Channel, type Pick } from "./channels";
import { cancelSchedule, clearSent, linkIdOf, recordSent, recordShares, scheduleSend, useSendState, type SendState } from "./send-store";

const CHANNELS: Channel[] = ["kakao", "mail"];

/** "11. 19. 14:32" */
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** 예약 시각이 되면 onFire를 부른다. 이미 지난 예약이면 바로 부른다. 화면에는 children을 그대로 그린다 */
function ScheduleRunner({ at, onFire, children }: { at: string; onFire: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const t = setTimeout(onFire, Math.max(0, new Date(at).getTime() - Date.now()));
    return () => clearTimeout(t);
  }, [at, onFire]);
  return <>{children}</>;
}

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

export function SendClient() {
  const reviewed = useReviewed();
  const sendState = useSendState();
  const roster = rosterStore.use();
  const settings = settingsStore.use();
  const remoteOpens = useRemoteOpens(sendState?.shares);
  const archive = useArchive();
  const insuranceDone = useInsuranceDone();
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [batchIdx, setBatchIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"now" | "later">("now");
  const [when, setWhen] = useState("");
  const [whenError, setWhenError] = useState<string | null>(null);

  if (reviewed.status === "loading") return <p className="text-muted-foreground">불러오는 중…</p>;
  if (reviewed.status === "no-file") {
    return (
      <Guide
        title="아직 발송할 파일이 없어요"
        text="급여대장을 올려 변환하면 명세서가 만들어지고, 여기서 발송할 수 있어요."
        href="/upload"
        button="파일 올리러 가기"
      />
    );
  }
  const { batches, issuable, signature } = reviewed;
  const batch: PayrollBatch | undefined = batches[batchIdx] ?? batches[0];
  if (!batch || batch.employees.length === 0) return <p className="text-muted-foreground">발송할 직원이 없어요.</p>;

  // 발송은 오류가 없는 직원이 대상이다 (따로 확인을 누르지 않아도 된다)
  const ready = batch.employees.filter((e) => issuable.has(e.id));
  const blocked = batch.employees.length - ready.length;
  const records = sendState && sendState.signature === signature ? sendState.records : {};
  const localOpens = sendState && sendState.signature === signature ? (sendState.opens ?? {}) : {};
  // 같은 브라우저에서 연 기록 + 다른 기기에서 연 기록(서버)
  const opens: Record<string, { at: string }> = { ...localOpens };
  if (sendState?.signature === signature) for (const [id, at] of Object.entries(remoteOpens)) opens[id] ??= { at };

  const pickOf = (e: EmployeePay): Pick => picks[e.id] ?? defaultPick(e, roster);
  const sentAt = (e: EmployeePay, c: Channel) => records[e.id]?.[c]?.at;

  // 확인 카드 숫자

  // 이번에 보낼 것: 선택했고, 보낼 수 있고, 아직 안 보낸 것
  const toSend = ready.flatMap((e) =>
    CHANNELS.filter((c) => pickOf(e)[c] && availability(e, c, roster).ok && !sentAt(e, c)).map((c) => ({ employeeId: e.id, channel: c })),
  );
  const alreadySent = ready.reduce((n, e) => n + CHANNELS.filter((c) => sentAt(e, c)).length, 0);
  const sentPeople = ready.filter((e) => CHANNELS.some((c) => sentAt(e, c)));

  // 발송 대상을 겹치지 않게 넷으로 나눈다: 발송 완료(한 곳이라도 보냄) → 보낼 수 없음 → 발송 예정(보낼 곳을 골랐음) → 선택 안 함
  const sentIds = new Set(sentPeople.map((e) => e.id));
  const pendingIds = new Set(toSend.map((i) => i.employeeId));
  const blockedPeople = ready.filter((e) => !sentIds.has(e.id) && !availability(e, "kakao", roster).ok && !availability(e, "mail", roster).ok);
  const pendingPeople = ready.filter((e) => !sentIds.has(e.id) && pendingIds.has(e.id));

  function toggle(e: EmployeePay, c: Channel) {
    const cur = pickOf(e);
    setPicks((p) => ({ ...p, [e.id]: { ...cur, [c]: !cur[c] } }));
  }

  /** 직원별 명세서를 서버에 올리고 보낸 것으로 기록한다 (지금 발송·예약 시각 도달 모두 여기로 온다) */
  function sendItems(items: { employeeId: string; channel: Channel }[]) {
    if (items.length === 0 || sending) return;
    setSending(true);
    setShareNote(null);
    // 다른 기기에서도 열리게 명세서를 서버에 올린다. 이미 올린 직원은 같은 링크로 내용만 새로 덮어쓴다
    const shares = { ...(sendState?.signature === signature ? sendState.shares : undefined) };
    const publish: PublishItem[] = [...new Set(items.map((i) => i.employeeId))].flatMap((employeeId) => {
      const cur = batches.find((b) => b.employees.some((x) => x.id === employeeId));
      const e = cur?.employees.find((x) => x.id === employeeId);
      if (!cur || !e) return [];
      const reg = roster?.find((r) => r.memberId === e.match?.memberId);
      shares[employeeId] ??= newShareId();
      return [
        {
          id: shares[employeeId],
          employeeId,
          payload: payloadOf(cur, e, statementContextOf(settings, roster, cur).forEmployee(e)),
          births: [e.birthDate, reg?.birthDate],
        },
      ];
    });
    const started = Date.now();
    publishShares(signature, publish)
      .then((r) => {
        if (r.enabled) recordShares(signature, shares);
        else setShareNote("공유 저장소(Supabase)가 연결되지 않아서, 명세서 링크는 이 브라우저에서만 열려요.");
      })
      .catch(() => setShareNote("명세서를 서버에 올리지 못했어요. 링크는 이 브라우저에서만 열려요. 잠시 뒤 다시 보내 보세요."))
      .finally(() => {
        // 시연: 실제 발송 대신 보낸 것으로 기록한다
        setTimeout(() => {
          recordSent(signature, items);
          setSending(false);
        }, Math.max(0, 900 - (Date.now() - started)));
      });
  }

  const schedule = sendState?.signature === signature ? sendState.schedule : undefined;

  function reserve() {
    const at = new Date(when);
    if (!when || Number.isNaN(at.getTime())) return setWhenError("예약할 날짜와 시간을 골라 주세요.");
    if (at.getTime() <= Date.now() + 10_000) return setWhenError("지금보다 뒤의 시각을 골라 주세요.");
    setWhenError(null);
    scheduleSend(signature, at.toISOString(), toSend);
    setMode("now");
  }

  /** 예약 시각이 됐을 때: 예약을 지우고, 그 사이 이미 보낸 것을 뺀 나머지를 보낸다 */
  function fireSchedule() {
    if (!schedule) return;
    cancelSchedule(signature);
    sendItems(schedule.items.filter((i) => !records[i.employeeId]?.[i.channel]));
  }

  /** 이 시각 기준 'datetime-local' 입력값 (예: 2026-11-27T14:30) */
  function localInput(ms: number) {
    const d = new Date(ms - new Date().getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }

  // 화면 맨 위 한 줄: 총인원 중 몇 명에게 보내는지
  const total = batch.employees.length;
  const cantSendCount = blocked + blockedPeople.length;
  const toSendPeople = pendingPeople.length;
  const headline =
    toSendPeople > 0
      ? `${toSendPeople === total ? `${total}명에게` : `총 ${total}명 중 ${toSendPeople}명에게`} ${sentPeople.length > 0 ? "더 " : ""}보낼게요`
      : sentPeople.length > 0
        ? `${sentPeople.length === total ? `${total}명에게` : `총 ${total}명 중 ${sentPeople.length}명에게`} 보냈어요`
        : "보낼 사람이 없어요";
  // 다 보낸 뒤: 큰 버튼을 '발송 결과 보기'로 바꾸고, 신고할 일이 있을 때만 4대보험 버튼을 보여 준다
  const allSent = toSendPeople === 0 && sentPeople.length > 0;
  const insuranceTodo = archive && insuranceDone ? insuranceTasks(archive.map((a) => a.batch)).filter((t) => !insuranceDone[t.id]).length : 0;
  const sendable = ready.filter((e) => !blockedPeople.some((x) => x.id === e.id));

  return (
    <div className="flex flex-col gap-5 pb-36">
      {batches.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {batches.map((b, i) => (
            <Button
              key={b.id}
              size="sm"
              variant={b === batch ? "default" : "outline"}
              onClick={() => {
                setBatchIdx(i);
                setSelectedId(null);
              }}
            >
              {b.companyName} · {b.payPeriod}
            </Button>
          ))}
        </div>
      )}

      {/* 한 줄 요약 */}
      <section className="flex flex-col gap-1 rounded-3xl bg-white px-6 py-7 shadow-sm ring-1 ring-neutral-200/70">
        <p className="text-sm text-muted-foreground">
          {periodText(batch.payPeriod)} · {batch.companyName}
        </p>
        <p className="text-2xl font-bold leading-snug">{headline}</p>
        {sentPeople.length > 0 && (
          <p className="mt-1 text-sm text-muted-foreground">
            열람 확인 {sentPeople.filter((e) => opens[e.id]).length}/{sentPeople.length}명
          </p>
        )}
      </section>

      {/* 보낼 수 없는 직원: 이유는 눌러서 본다 */}
      {cantSendCount > 0 && (
        <details className="group rounded-2xl bg-amber-50 text-sm text-amber-950 ring-1 ring-amber-200">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-medium">
            {cantSendCount}명은 보낼 수 없어요
            <ChevronRight className="size-5 transition-transform group-open:rotate-90" />
          </summary>
          <div className="flex flex-col gap-3 px-5 pb-4">
            {blocked > 0 && (
              <p>
                오류가 남은 직원 {blocked}명이 있어요.{" "}
                <Link href={withFrom("/review", "send")} className="font-semibold underline underline-offset-2">
                  확인·수정으로 가기
                </Link>
              </p>
            )}
            {blockedPeople.map((e) => (
              <p key={e.id}>
                <b>{e.name}</b> · {unsentReason(e, roster).guide}{" "}
                <Link href={withFrom("/employees", "send")} className="font-semibold underline underline-offset-2">
                  임직원 관리로 가기
                </Link>
              </p>
            ))}
          </div>
        </details>
      )}
      {!batch.payDate && (
        <Link href={withFrom("/review", "send")} className="rounded-2xl bg-amber-50 px-5 py-4 text-sm font-medium text-amber-950 ring-1 ring-amber-200">
          지급일이 비어 있어요. 안내에 &lsquo;지급일 미정&rsquo;으로 나가요 ›
        </Link>
      )}

      {ready.length === 0 && (
        <Guide
          title="발송할 수 있는 직원이 없어요"
          text={`${batch.companyName}의 직원 ${batch.employees.length}명 모두 오류가 남아 있어요. 확인·수정 화면에서 오류를 고치면 발송할 수 있어요.`}
          href={withFrom("/review", "send")}
          button="담당자 확인·수정으로 가기"
        />
      )}

      {/* 예약 */}
      {schedule && (
        <ScheduleRunner at={schedule.at} onFire={fireSchedule}>
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sky-50 px-5 py-4 text-sm text-sky-900 ring-1 ring-sky-200">
            <span>
              <b>{fmtTime(schedule.at)}</b>에 보낼 예정이에요.
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" disabled={sending} onClick={fireSchedule}>
                지금 보내기
              </Button>
              <Button size="sm" variant="ghost" onClick={() => cancelSchedule(signature)}>
                예약 취소
              </Button>
            </span>
          </div>
        </ScheduleRunner>
      )}
      {!schedule && mode === "later" && (
        <div className="flex flex-col gap-3 rounded-2xl bg-white px-5 py-4 text-sm ring-1 ring-neutral-200">
          <label className="flex flex-col gap-1">
            <span className="font-medium">언제 보낼까요?</span>
            <input type="datetime-local" value={when} onChange={(ev) => setWhen(ev.target.value)} className="h-12 rounded-xl border border-neutral-300 px-3 text-base" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setWhen(localInput(Date.now() + 60_000))}>
              1분 뒤 (시연)
            </Button>
            <Button size="sm" disabled={toSend.length === 0} onClick={reserve}>
              예약하기
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode("now")}>
              그만두기
            </Button>
          </div>
          {whenError && <span className="text-red-600">{whenError}</span>}
        </div>
      )}
      {shareNote && (
        <p role="status" className="text-sm text-amber-700">
          {shareNote}
        </p>
      )}

      {/* 받는 사람: 한 줄씩, 누르면 보내는 방법을 고른다 */}
      {sendable.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-base font-bold">받는 사람</h2>
          <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-neutral-200/70">
            {sendable.map((e) => {
              const pick = pickOf(e);
              const open = selectedId === e.id;
              const sent = CHANNELS.some((c) => sentAt(e, c));
              const chosen = CHANNELS.filter((c) => pick[c] && availability(e, c, roster).ok);
              const label = sent ? "보냈어요" : chosen.length > 0 ? chosen.map((c) => CHANNEL_LABEL[c]).join("·") : "보내지 않음";
              const note = secretNote(e, roster);
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setSelectedId(open ? null : e.id)} className="flex w-full items-center gap-3 px-6 py-5 text-left hover:bg-neutral-50">
                    <span className="flex-1 truncate text-base font-semibold">{e.name}</span>
                    <span className={`text-sm ${sent ? "text-emerald-700" : "text-neutral-500"}`}>{sent ? "✓ " : ""}{label}</span>
                    <ChevronRight className={`size-5 shrink-0 text-neutral-300 transition-transform ${open ? "rotate-90" : ""}`} />
                  </button>
                  {open && (
                    <div className="flex flex-col gap-3 bg-neutral-50 px-6 pb-5 pt-1">
                      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <MatchBadge e={e} />
                        {e.match?.status === "matched" ? `${maskPhone(e.match.phone)} · ${maskEmail(e.match.email)}` : "연락처 없음"}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {CHANNELS.map((c) => {
                          const av = availability(e, c, roster);
                          const done = sentAt(e, c);
                          return (
                            <div key={c} className="flex flex-col gap-1">
                              <Button
                                variant={pick[c] && av.ok ? "default" : "outline"}
                                aria-pressed={pick[c] && av.ok}
                                disabled={!av.ok || !!done}
                                onClick={() => toggle(e, c)}
                              >
                                {done ? "✓ " : ""}
                                {CHANNEL_LABEL[c]}
                              </Button>
                              <span className="text-[11px] text-muted-foreground">
                                {done ? `${fmtTime(done)} 발송(시연)` : av.ok ? (pick[c] ? "보낼 예정" : "보내지 않음") : av.reason}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {note && (
                        <p className={`rounded-xl px-3 py-2 text-xs ${note.blocked ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                          <b>열람 비밀번호 정보 없음 · </b>
                          {note.message}{" "}
                          <Link href={withFrom("/employees", "send")} className="font-semibold underline underline-offset-2">
                            임직원 관리로 가기
                          </Link>
                        </p>
                      )}
                      {sent && (opens[e.id] ? <p className="text-xs text-emerald-700">✓ 열람 확인 · {fmtTime(opens[e.id].at)}</p> : <p className="text-xs text-muted-foreground">아직 안 열었어요</p>)}
                      <details className="text-sm">
                        <summary className="cursor-pointer font-medium">받는 모양 미리보기</summary>
                        <div className="mt-3">
                          <Preview batch={batch} employee={e} sendState={sendState} signature={signature} />
                        </div>
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="px-1 text-xs text-muted-foreground">
        시연이라 실제 알림톡·메일은 나가지 않아요. 보내면 명세서 링크가 만들어져 휴대폰에서도 열 수 있어요.
      </p>

      {/* 아래 고정: 큰 버튼 하나 */}
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 border-t bg-white/95 px-4 pb-5 pt-3 backdrop-blur">
        {allSent ? (
          <>
            <Button asChild size="lg" className="h-14 w-full max-w-xl rounded-2xl text-base font-bold">
              <Link href="/send/history">발송 결과 보기</Link>
            </Button>
            <div className="grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
              {insuranceTodo > 0 && (
                <Button asChild variant="outline" className="h-12 rounded-2xl text-[15px]">
                  <Link href="/insurance">4대보험 신고 {insuranceTodo}건</Link>
                </Button>
              )}
              <Button asChild variant="outline" className={`h-12 rounded-2xl text-[15px] ${insuranceTodo > 0 ? "" : "sm:col-span-2"}`}>
                <Link href="/dashboard">대시보드로</Link>
              </Button>
            </div>
            <button type="button" className="text-sm text-muted-foreground underline underline-offset-2" onClick={clearSent}>
              발송 기록 지우기
            </button>
          </>
        ) : (
          <>
            <Button
              size="lg"
              className="h-14 w-full max-w-xl rounded-2xl text-base font-bold"
              disabled={toSend.length === 0 || sending}
              onClick={() => sendItems(toSend)}
            >
              {sending ? "보내는 중…" : toSendPeople > 0 ? `${toSendPeople}명에게 보내기` : "보낼 대상이 없어요"}
            </Button>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
              {!schedule && toSend.length > 0 && (
                <button type="button" className="underline underline-offset-2" onClick={() => setMode("later")}>
                  예약해서 보내기
                </button>
              )}
              <Link href="/send/history" className="underline underline-offset-2">
                발송 결과 보기
              </Link>
              <Link href="/ledger" className="underline underline-offset-2">
                급여대장
              </Link>
              {alreadySent > 0 && (
                <button type="button" className="underline underline-offset-2" onClick={clearSent}>
                  발송 기록 지우기
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- 조각들 ----------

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

/** 받는 사람이 보게 될 알림톡·메일 미리보기 */
function Preview({
  batch,
  employee: e,
  sendState,
  signature,
}: {
  batch: PayrollBatch;
  employee: EmployeePay;
  sendState: SendState | null;
  signature: string;
}) {
  const [tab, setTab] = useState<Channel>("kakao");
  const [copied, setCopied] = useState(false);
  const linkId = linkIdOf(sendState, signature, e.id);
  const shared = linkId !== e.id;
  const link = `${window.location.origin}/p/${linkId}`;
  const period = periodText(batch.payPeriod);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="text-sm text-muted-foreground">미리보기 · {e.name}님이 받는 모양</p>
        <div className="ml-auto flex gap-1">
          {CHANNELS.map((c) => (
            <Button key={c} size="sm" variant={tab === c ? "default" : "outline"} onClick={() => setTab(c)}>
              {CHANNEL_LABEL[c]}
            </Button>
          ))}
        </div>
      </div>

      {shared ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
          <span className="text-muted-foreground">다른 기기에서도 열리는 링크</span>
          <code className="min-w-0 flex-1 truncate">{link}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard?.writeText(link).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? "복사했어요" : "링크 복사"}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">시연: 아래 버튼을 누르면 직원이 명세서를 연 것으로 기록돼요. 발송하면 다른 기기에서도 열리는 링크가 만들어져요.</p>
      )}

      {tab === "kakao" ? (
        <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
          <div className="bg-[#FEE500] px-4 py-2 text-xs font-medium text-black">알림톡 도착</div>
          <div className="flex flex-col gap-3 px-4 py-4 text-sm">
            <p className="font-semibold">[{batch.companyName}] 급여명세서 안내</p>
            <p>
              {e.name}님, {period} 급여명세서가 도착했어요.
            </p>
            <p className="text-muted-foreground">지급일: {dateText(batch.payDate)}</p>
            <a href={link} className="rounded-md border bg-muted px-3 py-2 text-center font-medium hover:bg-muted/70">
              명세서 확인하기
            </a>
            <p className="text-xs text-muted-foreground">명세서는 개인정보라서 열 때 생년월일 6자리(예: 790126, 점 없이 숫자만)를 입력해야 해요.</p>
            <p className="text-xs text-muted-foreground">이 메시지는 급여명세서 수신에 동의하신 분께 발송돼요.</p>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
          <dl className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 border-b bg-muted/50 px-4 py-3 text-xs">
            <dt className="text-muted-foreground">받는 사람</dt>
            <dd>{e.match?.email ?? "메일 주소 없음"}</dd>
            <dt className="text-muted-foreground">제목</dt>
            <dd className="font-medium">
              [{batch.companyName}] {period} 급여명세서
            </dd>
          </dl>
          <div className="flex flex-col gap-3 px-4 py-4 text-sm">
            <p>안녕하세요, {e.name}님.</p>
            <p>
              {period} 급여명세서를 보내드려요. 아래 버튼을 누르면 지급·공제 내역을 확인할 수 있어요. (지급일 {dateText(batch.payDate)})
            </p>
            <a href={link} className="rounded-md border bg-muted px-3 py-2 text-center font-medium hover:bg-muted/70">
              명세서 보기
            </a>
            <p className="text-xs text-muted-foreground">명세서는 개인정보라서 열 때 생년월일 6자리(예: 790126, 점 없이 숫자만)를 입력해야 해요.</p>
            <p className="text-xs text-muted-foreground">명세서 화면에서 &lsquo;PDF로 저장&rsquo;을 눌러 파일로 보관할 수도 있어요.</p>
            <p className="text-xs text-muted-foreground">문의는 급여 담당자에게 해 주세요.</p>
          </div>
        </div>
      )}
    </div>
  );
}
