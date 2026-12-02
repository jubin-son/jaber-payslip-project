"use client";
// 직원이 명세서를 보다가 급여 담당자(사업주)에게 문의를 보내는 창. 명세서 아래 'PDF로 저장' 옆에 있다.
// 궁금한 항목(기본급, 소득세 등)을 골라 보내면 담당자의 발송 관리 > 발송 결과 화면에 나온다.
import { useState, type FormEvent } from "react";
import { Check, MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cleanInquiry, MAX_MESSAGE, type InquiryInput } from "@/lib/inquiry";
import type { EmployeePay } from "@/types/payroll";

export type SendResult = "ok" | "limit" | "error";

const FAIL_TEXT: Record<Exclude<SendResult, "ok">, string> = {
  limit: "이 명세서로 보낼 수 있는 문의 수를 넘었어요. 급여 담당자에게 직접 연락해 주세요.",
  error: "문의를 보내지 못했어요. 잠시 뒤에 다시 보내 주세요.",
};

export function InquiryForm({
  employee,
  preview,
  onSend,
}: {
  employee: EmployeePay;
  /** 담당자 미리보기(?preview=1)에서는 창은 보여 주되 보내지 않는다 */
  preview: boolean;
  onSend: (input: InquiryInput) => Promise<SendResult>;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<InquiryInput[]>([]);
  const [fail, setFail] = useState<Exclude<SendResult, "ok"> | null>(null);

  const groups = [
    { title: "지급", labels: [...new Set(employee.earnings.map((i) => i.label))] },
    { title: "공제", labels: [...new Set(employee.deductions.map((i) => i.label))] },
  ].filter((g) => g.labels.length > 0);
  const input = cleanInquiry(picked, message);

  function toggle(label: string) {
    setPicked((p) => (p.includes(label) ? p.filter((l) => l !== label) : [...p, label]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!input || busy || preview) return;
    setBusy(true);
    setFail(null);
    const r = await onSend(input);
    setBusy(false);
    if (r !== "ok") {
      setFail(r);
      return;
    }
    setSent((s) => [...s, input]);
    setPicked([]);
    setMessage("");
    setOpen(false);
  }

  return (
    <section className="flex w-full flex-col gap-3">
      {sent.length > 0 && (
        <div role="status" className="flex flex-col gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <p className="flex items-center gap-1.5 font-semibold">
            <Check className="size-4" /> 문의를 보냈어요{sent.length > 1 ? ` (${sent.length}건)` : ""}
          </p>
          <p className="text-emerald-800">급여 담당자가 확인한 뒤 따로 연락드려요.</p>
          <ul className="flex flex-col gap-1 text-xs text-emerald-800">
            {sent.map((s, i) => (
              <li key={i} className="break-words">
                {s.items.length > 0 && <b>{s.items.join(", ")}</b>}
                {s.items.length > 0 && s.message && " · "}
                {s.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!open ? (
        <Button variant="outline" className="self-center" onClick={() => setOpen(true)}>
          <MessageCircleQuestion className="size-4" /> {sent.length > 0 ? "다른 문의 보내기" : "급여 담당자에게 문의하기"}
        </Button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border bg-background p-5 shadow-sm">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">급여 담당자에게 문의</h2>
            <p className="text-sm text-muted-foreground">궁금한 항목을 고르고 내용을 적어 주세요. 급여 담당자에게 전달돼요.</p>
          </div>

          {groups.map((g) => (
            <fieldset key={g.title} className="flex flex-col gap-2">
              <legend className="mb-2 text-xs font-medium text-muted-foreground">{g.title} 항목</legend>
              <div className="flex flex-wrap gap-1.5">
                {g.labels.map((label) => {
                  const on = picked.includes(label);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(label)}
                      className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                        on ? "border-neutral-900 bg-neutral-900 text-white" : "bg-white text-neutral-700 hover:bg-neutral-100"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">내용</span>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, MAX_MESSAGE))}
              rows={4}
              placeholder="예: 이번 달 연장수당이 지난달보다 적은 이유가 궁금해요."
              className="resize-y rounded-lg border bg-white px-3 py-2 text-sm"
            />
            <span className="self-end text-xs tabular-nums text-muted-foreground">
              {message.length}/{MAX_MESSAGE}
            </span>
          </label>

          {preview && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">담당자 미리보기라서 문의가 보내지지 않아요. 직원이 링크로 열면 보낼 수 있어요.</p>}
          {fail && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{FAIL_TEXT[fail]}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              닫기
            </Button>
            <Button type="submit" disabled={!input || busy || preview}>
              {busy ? "보내는 중…" : "보내기"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
