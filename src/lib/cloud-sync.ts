"use client";
// 브라우저 저장소(localStorage)를 서버(Supabase owner_data)와 맞춘다.
// - 화면은 지금처럼 브라우저 값을 바로 읽고 쓴다 (빠르고, 서버가 안 돼도 동작)
// - 값을 바꾸면 잠깐 뒤(0.8초) 서버에 올린다
// - 사업주 화면을 열거나 사업주를 바꾸면 서버 값을 받아 브라우저 값을 바꾼다 (다른 기기에서 고친 내용이 보인다)
// - 서버에 아직 없는 항목은 이 브라우저에 있던 값을 처음으로 올린다 (기능을 붙이기 전에 쓰던 데이터 옮기기)
// 각 저장소(hr-store, archive-store, insurance-done-store)가 registerCloud로 자기를 등록하고, 바뀔 때 markDirty를 부른다.
import { useSyncExternalStore } from "react";
import type { CloudKey } from "./cloud-keys";

type Entry = {
  get: () => unknown;
  /** 서버에서 받은 값으로 바꾼다 */
  replace: (value: unknown) => void;
  /** 처음 상태로 (다른 사업주로 바꿨는데 서버에 그 사업주 값이 없을 때) */
  reset: () => void;
};

export type CloudStatus =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "saving" }
  | { state: "saved"; at: string }
  | { state: "off" } // 서버 저장소 설정이 없음 (이 브라우저에만 저장)
  | { state: "missing" } // Supabase에 표가 아직 없음
  | { state: "error" };

/** 이 브라우저가 마지막으로 서버와 맞춘 사업주. 다른 사업주로 바꿨는지 알아볼 때 쓴다 */
const LAST_OWNER_KEY = "jaber.cloud.lastOwner.v1";
const PUSH_DELAY = 800;

const entries = new Map<CloudKey, Entry>();
const timers = new Map<CloudKey, ReturnType<typeof setTimeout>>();
const dirty = new Set<CloudKey>();
const listeners = new Set<() => void>();
let status: CloudStatus = { state: "idle" };
let owner: string | null = null;
/** 서버 값을 받기 전에는 올리지 않는다 (받기 전 값으로 서버를 덮지 않게) */
let ready = false;
/** 서버 값을 적용하는 중에 생긴 변경은 다시 올리지 않는다 */
let applying = false;
let inflight = 0;
let lastLoad = 0;
/** 사업주를 바꿨거나 처음 열어서 그 사업주의 서버 값을 기다리는 중 (화면에 앞 사업주 값·빈 화면을 잠깐 보이지 않게) */
let switching = false;

function setStatus(next: CloudStatus) {
  status = next;
  listeners.forEach((l) => l());
}

export function registerCloud(key: CloudKey, entry: Entry) {
  entries.set(key, entry);
  // 화면 코드가 나뉘어 늦게 불러온 저장소(예: 4대보험 화면에서만 쓰는 것)는 이미 받아 둔 서버 값을 바로 적용한다
  if (ready && owner) applyOne(key, entry);
}

/** 마지막으로 받은 서버 값과 그때 사업주를 바꿨는지 */
let lastData: Record<string, { value: unknown }> = {};
let lastSwitched = false;

function applyOne(key: CloudKey, entry: Entry) {
  const remote = lastData[key];
  applying = true;
  try {
    if (remote) {
      if (JSON.stringify(remote.value) !== JSON.stringify(entry.get())) entry.replace(remote.value);
      dirty.delete(key);
    } else if (lastSwitched) {
      // 다른 사업주로 바꿨는데 서버에 값이 없으면, 앞 사업주 값을 끌고 가지 않고 처음 상태에서 시작한다
      entry.reset();
      dirty.delete(key);
    } else {
      // 이 브라우저에서 쓰던 값을 처음으로 서버에 올린다
      dirty.add(key);
    }
  } finally {
    applying = false;
  }
  if (ready && dirty.has(key) && !timers.has(key)) schedule(key);
}

/** 저장소 값이 바뀌었을 때 부른다 */
export function markDirty(key: CloudKey) {
  if (applying) return;
  dirty.add(key);
  if (ready && owner) schedule(key);
}

function schedule(key: CloudKey) {
  clearTimeout(timers.get(key));
  const o = owner!;
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      void push(key, o);
    }, PUSH_DELAY),
  );
  setStatus({ state: "saving" });
}

async function push(key: CloudKey, o: string) {
  const entry = entries.get(key);
  if (!entry) return;
  inflight += 1;
  try {
    const res = await fetch("/api/owner-data", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: o, key, value: entry.get() }),
    });
    if (!res.ok) throw new Error(String(res.status));
    if (o === owner && !timers.has(key)) dirty.delete(key);
    if (inflight === 1 && timers.size === 0) setStatus({ state: "saved", at: new Date().toISOString() });
  } catch {
    setStatus({ state: "error" });
    // 잠시 뒤 다시 올린다 (그사이 다시 바뀌었거나 사업주를 바꿨으면 그쪽에서 처리)
    setTimeout(() => {
      if (owner === o && ready && dirty.has(key) && !timers.has(key)) schedule(key);
    }, 5000);
  } finally {
    inflight -= 1;
  }
}

/** 지금 기다리는 저장을 바로 보낸다 (사업주를 바꾸기 전, 페이지를 떠나기 전) */
function flush() {
  if (!owner || !ready) return;
  for (const [key, t] of timers) {
    clearTimeout(t);
    timers.delete(key);
    void push(key, owner);
  }
}

/** 사업주 화면을 열 때, 사업주를 바꿨을 때 부른다. 서버 값을 받아 브라우저 값을 바꾼다 */
export async function loadOwner(next: string) {
  if (!next) return;
  const changed = owner !== next;
  if (owner && changed) flush();
  if (changed) {
    switching = true;
    listeners.forEach((l) => l());
  }
  try {
    await load(next);
  } finally {
    // 받는 사이에 또 바꿨으면 그쪽 load가 끝낸다
    if (owner === next && switching) {
      switching = false;
      listeners.forEach((l) => l());
    }
  }
}

async function load(next: string) {
  owner = next;
  ready = false;
  lastLoad = Date.now();
  setStatus({ state: "loading" });

  let data: Record<string, { value: unknown }> = {};
  try {
    const res = await fetch(`/api/owner-data?owner=${encodeURIComponent(next)}`, { cache: "no-store" });
    if (res.status === 501) return setStatus({ state: "off" });
    if (res.status === 503) return setStatus({ state: "missing" });
    if (!res.ok) return setStatus({ state: "error" });
    data = ((await res.json()) as { data: typeof data }).data ?? {};
  } catch {
    return setStatus({ state: "error" });
  }
  if (owner !== next) return; // 받는 사이에 또 바꿨으면 버린다

  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST_OWNER_KEY);
  } catch {
    // 못 읽으면 처음 쓰는 브라우저로 본다
  }
  const switched = last !== null && last !== next;

  lastData = data;
  lastSwitched = switched;
  for (const [key, entry] of entries) applyOne(key, entry);
  try {
    localStorage.setItem(LAST_OWNER_KEY, next);
  } catch {
    // 저장이 안 되면 다음에 또 '처음 쓰는 브라우저'로 본다
  }
  ready = true;
  if (dirty.size > 0) dirty.forEach((k) => schedule(k));
  else setStatus({ state: "saved", at: new Date().toISOString() });
}

/** 다른 기기에서 고친 내용을 받아 오려고, 화면에 돌아왔을 때 다시 읽는다 (올릴 게 남아 있으면 건너뛴다) */
function onVisible() {
  if (document.visibilityState !== "visible" || !owner || !ready) return;
  if (dirty.size > 0 || timers.size > 0 || inflight > 0) return;
  if (Date.now() - lastLoad < 5000) return;
  void loadOwner(owner);
}

let started = false;
/** 사업주 화면이 처음 뜰 때 한 번 부른다 */
export function startCloudSync(currentOwner: string) {
  if (started) return;
  started = true;
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", flush);
  void loadOwner(currentOwner);
}

/** 사업주를 바꾼 뒤 서버 값을 다 받을 때까지 기다린다 (바꾸는 중이 아니면 바로 끝난다. 오래 걸리면 포기하고 넘어간다) */
export function whenSwitched(timeoutMs = 6000): Promise<void> {
  return new Promise((resolve) => {
    if (!switching) return resolve();
    const done = () => {
      clearTimeout(timer);
      listeners.delete(check);
      resolve();
    };
    const check = () => {
      if (!switching) done();
    };
    const timer = setTimeout(done, timeoutMs);
    listeners.add(check);
  });
}

/** 사업주를 바꾼 뒤 그 사업주의 서버 기록을 받는 중이면 true. 이때는 '기록이 없어요' 대신 '불러오는 중'을 보여 준다 */
export function useCloudSwitching(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => switching,
    () => false,
  );
}

export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );
}
