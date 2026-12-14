"use client";
// 직원 명세서의 언어 버튼. 고른 언어는 이 브라우저에 기억해서 다음 달 명세서도 같은 언어로 열린다.
import { useSyncExternalStore } from "react";
import { Globe } from "lucide-react";
import { htmlLang, isLang, LANGS, MESSAGES, type Lang } from "@/lib/payslip-i18n";

const KEY = "jaber.payslip.lang";
const listeners = new Set<() => void>();
// 저장이 막힌 브라우저에서도 이 화면 안에서는 바뀌도록 메모리에도 둔다
let picked: Lang | null = null;

function read(): Lang {
  if (picked) return picked;
  try {
    const v = localStorage.getItem(KEY);
    return isLang(v) ? v : "ko";
  } catch {
    return "ko";
  }
}

function setLang(lang: Lang) {
  picked = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // 저장이 안 되면 다음에 열 때 다시 고른다
  }
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => "ko",
  );
}

export function LangBar() {
  const lang = useLang();
  return (
    <div role="group" aria-label={MESSAGES[lang].chooseLang} className="mx-auto mb-4 flex w-full max-w-2xl flex-wrap items-center justify-center gap-1.5 print:hidden">
      <Globe aria-hidden className="size-4 text-muted-foreground" />
      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={htmlLang(l.code)}
          aria-pressed={lang === l.code}
          onClick={() => setLang(l.code)}
          className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
            lang === l.code ? "border-neutral-900 bg-neutral-900 text-white" : "bg-white text-neutral-700 hover:bg-neutral-100"
          }`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
