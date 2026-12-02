"use client";
// 직원 문의 저장소 (같은 브라우저 시연용). 직원이 명세서 링크를 새 탭으로 열어도 담당자 탭에 바로 보이도록
// 발송 기록(sessionStorage, 탭마다 따로)과 달리 localStorage에 두고, 다른 탭에서 바뀌면 storage 이벤트로 다시 읽는다.
// 다른 기기에서 보낸 문의는 Supabase에서 받아 합친다(useRemoteInquiries).
import { useSyncExternalStore } from "react";
import type { InquiryInput } from "@/lib/inquiry";

export type Inquiry = InquiryInput & { id: string; employeeId: string; at: string };

type State = {
  /** 어떤 파일의 명세서에 온 문의인지 (3단계 확인 결과의 signature) */
  signature: string;
  inquiries: Inquiry[];
  /** 담당자가 '확인함'으로 표시한 문의 id (서버에서 온 문의 포함) */
  done: string[];
};

const KEY = "jaber.inquiry.v1";
let cache: State | null | undefined;
const listeners = new Set<() => void>();

function read(): State | null {
  if (cache !== undefined) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as State) : null;
  } catch {
    cache = null;
  }
  return cache;
}

function commit(next: State) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장이 안 돼도 이 페이지 안에서는 cache로 동작한다
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cache = undefined;
    l();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** 지금 파일(signature)의 문의 상태. 다른 파일의 것이면 빈 값 */
export function useInquiryState(signature: string | undefined): { inquiries: Inquiry[]; done: Set<string> } {
  const state = useSyncExternalStore(subscribe, read, () => null);
  if (!state || !signature || state.signature !== signature) return { inquiries: [], done: new Set() };
  return { inquiries: state.inquiries, done: new Set(state.done) };
}

function base(signature: string): State {
  const cur = read();
  return cur && cur.signature === signature ? { signature, inquiries: [...cur.inquiries], done: [...cur.done] } : { signature, inquiries: [], done: [] };
}

/** 직원이 같은 브라우저에서 연 명세서로 문의를 남긴다 */
export function recordInquiry(signature: string, employeeId: string, input: InquiryInput) {
  const next = base(signature);
  next.inquiries.push({ ...input, id: crypto.randomUUID(), employeeId, at: new Date().toISOString() });
  commit(next);
}

/** 한 직원이 이 파일 명세서로 보낸 문의 수 */
export function inquiryCountOf(signature: string, employeeId: string): number {
  return base(signature).inquiries.filter((i) => i.employeeId === employeeId).length;
}

/** 담당자가 문의를 확인했다고 표시하거나 되돌린다 */
export function markInquiryDone(signature: string, id: string, done: boolean) {
  const next = base(signature);
  next.done = done ? [...new Set([...next.done, id])] : next.done.filter((d) => d !== id);
  commit(next);
}
