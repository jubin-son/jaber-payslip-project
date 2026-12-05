"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Cloud, CloudOff, Loader2, Menu, Store, X } from "lucide-react";
import { startCloudSync, useCloudStatus } from "@/lib/cloud-sync";
import { jaberCompanies } from "@/lib/jaber-db";
import { ownerStore, useOwner } from "@/lib/hr-store";
import { STEPS, stepOf } from "./site-header";

// 사업주 화면 왼쪽 메뉴. 맨 위에 내 사업장, 아래로 상위 메뉴 5개(기본 관리·임직원 관리·급여명세서 작성·급여명세서 관리·발송 관리).
// 급여명세서 작성 아래에는 업로드 → 확인·수정 → 명세서 변환 단계를, 발송 관리 아래에는 발송하기·발송 결과를 둔다.
type Item = { href: string; label: string; on: (pathname: string) => boolean; children?: Item[]; numbered?: boolean };

const under = (...prefixes: string[]) => (p: string) => prefixes.some((x) => p === x || p.startsWith(`${x}/`));

const MENU: Item[] = [
  { href: "/settings", label: "기본 관리", on: under("/settings") },
  { href: "/employees", label: "임직원 관리", on: under("/employees") },
  {
    href: "/upload",
    label: "급여명세서 작성",
    on: (p) => stepOf(p) !== undefined,
    numbered: true,
    children: STEPS.map((s) => ({ href: s.href, label: s.label, on: (p: string) => stepOf(p)?.href === s.href })),
  },
  {
    href: "/records",
    label: "급여명세서 관리",
    on: under("/records", "/dashboard", "/insurance"),
    children: [
      { href: "/records", label: "월별 명세서 기록", on: (p: string) => under("/records")(p) },
      { href: "/dashboard", label: "월별 대시보드", on: (p: string) => under("/dashboard")(p) },
      { href: "/insurance", label: "4대보험 신고 할 일", on: (p: string) => under("/insurance")(p) },
    ],
  },
  {
    href: "/send",
    label: "발송 관리",
    on: under("/send"),
    children: [
      { href: "/send", label: "발송하기", on: (p: string) => p === "/send" },
      { href: "/send/history", label: "발송 결과·재발송", on: under("/send/history") },
    ],
  },
];

export function AdminSidebar() {
  const pathname = usePathname();
  // 사업주 화면이 처음 뜨면 서버에 저장된 값을 받아 온다 (한 번만)
  useEffect(() => startCloudSync(ownerStore.get()), []);
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);
  // 메뉴에서 다른 화면으로 가면 휴대폰 메뉴를 닫는다
  if (open && openedAt !== pathname) setOpen(false);
  const current = MENU.find((it) => it.on(pathname));
  const currentChild = current?.children?.find((c) => c.on(pathname));
  return (
    <nav aria-label="관리 메뉴" className="print:hidden">
      {/* 넓은 화면: 왼쪽 세로 메뉴 */}
      <div className="sticky top-16 hidden w-52 shrink-0 flex-col gap-5 border-r border-neutral-100 bg-white px-4 py-8 lg:flex lg:h-[calc(100vh-4rem)]">
        <MyBusiness />
        <MenuList pathname={pathname} />
        <div className="flex flex-col gap-2 lg:mt-auto">
          <CloudBadge />
          <OwnerSwitch />
        </div>
      </div>
      {/* 좁은 화면: 지금 메뉴 이름 + 펼치는 전체 메뉴 (작성 단계는 상단 바의 단계 이동에 나온다) */}
      <div className="border-b border-neutral-100 bg-white lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => {
            setOpenedAt(pathname);
            setOpen((v) => !v);
          }}
          className="flex w-full items-center gap-2 px-4 py-3 text-left"
        >
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {current?.label ?? "메뉴"}
            {currentChild && current?.href !== "/upload" && <span className="font-medium text-neutral-400"> · {currentChild.label}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-neutral-200 px-3 py-1.5 text-sm font-semibold text-neutral-700">
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
            {open ? "닫기" : "메뉴"}
          </span>
        </button>
        {open && (
          <div id="mobile-menu" className="flex flex-col gap-4 border-t border-neutral-100 px-4 pb-5 pt-4">
            <MyBusiness />
            <MenuList pathname={pathname} />
            <CloudBadge />
            <OwnerSwitch />
          </div>
        )}
      </div>
    </nav>
  );
}

function MenuList({ pathname }: { pathname: string }) {
  return (
    <ul className="flex flex-col gap-1">
      {MENU.map((it) => {
        const on = it.on(pathname);
        return (
          <li key={it.href} className="flex flex-col gap-1">
            <Link
              href={it.href}
              aria-current={on && !it.children ? "page" : undefined}
              className={`rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors lg:py-2 ${
                on
                  ? it.children
                    ? "bg-neutral-100 text-neutral-900"
                    : "bg-neutral-900 text-white"
                  : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              }`}
            >
              {it.label}
            </Link>
            {it.children && (
              <ol className="ml-3 flex flex-col gap-0.5 border-l border-neutral-200 pl-2">
                {it.children.map((c, i) => {
                  const cOn = c.on(pathname);
                  return (
                    <li key={c.href}>
                      <Link
                        href={c.href}
                        aria-current={cOn ? "page" : undefined}
                        className={`flex items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium transition-colors lg:py-1.5 ${
                          cOn ? "bg-neutral-900 text-white" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                        }`}
                      >
                        {it.numbered && (
                          <span
                            className={`flex size-4 items-center justify-center rounded-full text-[10px] ${
                              cOn ? "bg-white text-neutral-900" : "bg-neutral-100 text-neutral-500"
                            }`}
                          >
                            {i + 1}
                          </span>
                        )}
                        {c.label}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** 로그인한 사업주의 사업장 (여러 곳이면 가입한 사업장 외 몇 곳인지) */
function MyBusiness() {
  const owner = useOwner();
  const more = owner ? owner.workplaces.length - 1 : 0;
  return (
    <Link href="/settings" className="flex items-center gap-2 rounded-xl bg-neutral-50 px-3 py-2.5 hover:bg-neutral-100">
      <Store className="size-4 shrink-0 text-neutral-500" />
      <span className="flex min-w-0 flex-col">
        <span className="text-[11px] text-muted-foreground">내 사업장{more > 0 ? ` ${more + 1}곳` : ""}</span>
        <span className="truncate text-sm font-bold">
          {owner?.company.name ?? "…"}
          {more > 0 && <span className="font-medium text-muted-foreground"> 외 {more}곳</span>}
        </span>
      </span>
    </Link>
  );
}

/** 로그인이 붙기 전까지 쓰는 테스트용 사업주 바꾸기 (테스트 데이터 16곳 중 하나) */
function OwnerSwitch() {
  const owner = useOwner();
  if (!owner) return null;
  return (
    <label className="flex flex-col gap-1 rounded-xl border border-dashed border-neutral-300 p-2 text-[11px] text-muted-foreground">
      테스트: 로그인한 사업주
      <select
        value={owner.login}
        onChange={(e) => ownerStore.set(() => e.target.value)}
        className="rounded-md border bg-white px-1.5 py-1.5 text-sm text-foreground lg:py-1 lg:text-xs"
      >
        {jaberCompanies.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** 서버 저장 상태. 다른 기기에서 열어도 같은 내용이 나오는지 사장님이 알 수 있게 짧게 보여 준다 */
function CloudBadge() {
  const st = useCloudStatus();
  const time = st.state === "saved" ? new Date(st.at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "";
  const view: Record<typeof st.state, { icon: React.ReactNode; text: string; tone: string }> = {
    idle: { icon: <Cloud className="size-3.5" />, text: "저장소 연결 중…", tone: "text-neutral-400" },
    loading: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "저장된 내용 불러오는 중…", tone: "text-neutral-500" },
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "저장 중…", tone: "text-neutral-500" },
    saved: { icon: <Cloud className="size-3.5" />, text: `저장됨 · ${time}`, tone: "text-emerald-700" },
    off: { icon: <CloudOff className="size-3.5" />, text: "이 브라우저에만 저장돼요", tone: "text-neutral-400" },
    missing: { icon: <CloudOff className="size-3.5" />, text: "저장소 준비가 안 됐어요 (이 브라우저에만 저장)", tone: "text-amber-700" },
    error: { icon: <CloudOff className="size-3.5" />, text: "저장하지 못했어요. 다시 시도할게요", tone: "text-red-600" },
  };
  const v = view[st.state];
  return (
    <p role="status" className={`flex items-center gap-1.5 px-1 text-[11px] font-medium ${v.tone}`} title="다른 기기에서 같은 사업주로 열어도 같은 내용이 나와요">
      {v.icon}
      {v.text}
    </p>
  );
}
