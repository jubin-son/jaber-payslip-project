"use client";
// 사장님 화면 오른쪽 아래 '자버 도우미' 챗봇. 앱 쓰는 법, 명세서 항목 뜻, 내 사업장 인건비 변화를 물어볼 수 있다.
// 대화는 이 화면에만 있고(새로고침하면 사라짐) 서버(api/chat)는 Gemini에 물어 답만 돌려준다.
// 내 사업장 숫자는 이름을 별칭으로 바꿔 보내고, 답이 오면 이 화면에서 실제 이름으로 되돌린다(lib/ai/chat-context.ts).
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildChatContext, ownedArchive, restoreNames } from "@/lib/ai/chat-context";
import { useArchive } from "@/lib/archive-store";
import { useOwner } from "@/lib/hr-store";

type Turn = { role: "user" | "model"; text: string };

const SUGGESTIONS = ["처음인데 뭐부터 하면 돼요?", "빨간 표시는 뭘 고치라는 거예요?", "식대 비과세가 뭐예요?", "4대보험 신고는 언제 해요?"];
/** 명세서 기록이 있을 때 맨 앞에 보이는 질문 */
const NUMBER_SUGGESTIONS = ["이번 달 인건비가 지난달보다 왜 달라졌어요?", "이번 달 공제 합계는 얼마예요?"];

/** 답에 섞여 오는 **굵게**만 살리고 나머지는 글자 그대로 보여 준다 */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

export function ChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const all = useArchive();
  const owner = useOwner();
  const context = useMemo(() => (all && owner ? buildChatContext(ownedArchive(all, owner)) : null), [all, owner]);
  const suggestions = context ? [...NUMBER_SUGGESTIONS, ...SUGGESTIONS.slice(0, 2)] : SUGGESTIONS;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  // 화면 아래에 붙은 버튼 줄(data-bottom-bar: 다음·발송 버튼)이 있으면, 폰에서는 그 줄 위로 올려 버튼을 가리지 않게 한다
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const measure = () => {
      const bar = document.querySelector<HTMLElement>("[data-bottom-bar]");
      const top = bar?.getBoundingClientRect().top ?? window.innerHeight;
      setLift(window.innerWidth < 640 && top < window.innerHeight ? Math.round(window.innerHeight - top) : 0);
    };
    let raf = 0;
    const watch = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    measure();
    // 위에서 sticky로 붙은 줄은 스크롤에 따라 위치가 바뀌므로 스크롤할 때도 다시 잰다
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    setTurns(next);
    setInput("");
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, page: pathname, context: context?.text ?? "" }),
      });
      if (res.ok) {
        const { text } = (await res.json()) as { text: string };
        // 다음 질문 때 대화가 다시 서버로 가므로, 저장은 별칭 그대로 하고 보여 줄 때만 이름으로 바꾼다
        setTurns([...next, { role: "model", text }]);
      } else {
        setError(res.status === 501 ? "챗봇이 아직 준비되지 않았어요." : (await res.text()) || "답을 받지 못했어요. 다시 물어봐 주세요.");
      }
    } catch {
      setError("인터넷 연결을 확인하고 다시 물어봐 주세요.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="자버 도우미 열기"
        style={lift ? { bottom: lift + 12 } : undefined}
        className={`fixed right-4 z-40 flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-indigo-700 sm:right-5 print:hidden ${
          lift ? "" : "bottom-4 sm:bottom-5"
        }`}
      >
        <MessageCircle className="size-5" /> 자버 도우미
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="자버 도우미"
      className="fixed inset-x-3 bottom-3 z-40 flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:h-[560px] sm:w-[380px] print:hidden"
    >
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <p className="font-semibold">자버 도우미</p>
          <p className="text-xs text-muted-foreground">앱 쓰는 법, 항목 뜻, 내 인건비 변화를 물어보세요</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="닫기" onClick={() => setOpen(false)}>
          <X />
        </Button>
      </header>

      <div ref={listRef} className="flex min-h-40 flex-1 flex-col gap-3 overflow-y-auto bg-neutral-50 px-4 py-4 text-sm">
        {turns.length === 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-muted-foreground">무엇이 궁금하세요?</p>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                className="self-start rounded-full border bg-white px-3 py-1.5 text-left hover:border-indigo-300 hover:bg-indigo-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 leading-relaxed ${
              t.role === "user" ? "self-end bg-indigo-600 text-white" : "self-start border bg-white"
            }`}
          >
            {t.role === "model" ? <Rich text={context ? restoreNames(t.text, context.names) : t.text} /> : t.text}
          </div>
        ))}
        {busy && <p className="self-start text-muted-foreground">생각하는 중…</p>}
        {error && (
          <p role="alert" className="self-start text-destructive">
            {error}
          </p>
        )}
      </div>

      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // 한글 조합 중 Enter는 글자 확정이라 보내지 않는다
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(input);
            }
          }}
          rows={1}
          maxLength={1000}
          placeholder="질문을 입력하세요"
          className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border px-3 py-2 text-sm outline-none focus:border-indigo-400"
        />
        <Button type="submit" size="icon" aria-label="보내기" disabled={busy || !input.trim()}>
          <Send />
        </Button>
      </form>
      <p className="px-3 pb-2 text-[11px] text-muted-foreground">AI 답변이라 틀릴 수 있어요. 직원 이름·주민번호 같은 개인정보는 적지 마세요.</p>
    </div>
  );
}
