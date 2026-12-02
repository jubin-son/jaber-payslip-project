"use client";
// 4대보험 신고 할 일 중 '신고했어요'로 끝낸 것을 기억한다. 브라우저(localStorage)에 할 일 id → 끝낸 시각으로 둔다.
// 다른 탭에서 바꿔도 storage 이벤트로 따라온다.
import { useSyncExternalStore } from "react";

const KEY = "jaber.insurance-done.v1";
type Done = Record<string, string>;
let cache: Done | undefined;
const listeners = new Set<() => void>();

function read(): Done {
  if (cache !== undefined) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Done;
  } catch {
    cache = {};
  }
  return cache;
}

/** 끝낸 표시를 켜고 끈다 */
export function toggleInsuranceDone(id: string) {
  const next = { ...read() };
  if (next[id]) delete next[id];
  else next[id] = new Date().toISOString();
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장이 안 돼도 이 탭 안에서는 cache로 동작한다
  }
  listeners.forEach((l) => l());
}

/** 서버에서 그릴 때는 null */
export function useInsuranceDone(): Done | null {
  return useSyncExternalStore(
    (l) => {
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
    },
    read,
    () => null,
  );
}
