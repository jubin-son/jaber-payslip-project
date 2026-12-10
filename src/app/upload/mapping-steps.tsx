"use client";
// 업로드 뒤 '직원 연결'과 '수당 매핑' 단계.
// 파일에서 읽은 직원을 임직원 명부의 직원과 잇고(없으면 신규 생성), 급여대장 항목을 표준 항목(계정과목)에 잇는다.
// 사전에 없는 항목은 AI(api/ai-map)가 추천하고, 담당자가 고른 연결은 기본 관리의 '엑셀 항목 연결'에 저장돼 다음 달부터 자동 연결된다.
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, ChevronRight, Info, Loader2, Pencil, RotateCw, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { JaberEmployee } from "@/lib/jaber-db";
import { normName } from "@/lib/jaber-match";
import { lookupRole, normalizeLabel } from "@/lib/parser/dictionary";
import type { ItemLink } from "@/lib/hr-store";
import { DEDUCTION_CATEGORIES, EARNING_CATEGORIES, type PayCategory, type PayrollBatch } from "@/types/payroll";
import type { AiMapSuggestion } from "@/app/api/ai-map/route";

/** 직원 줄의 선택: 명부 직원의 회원번호, 신규 생성, 아직 안 고름 */
export type EmployeeChoice = { memberId: string } | { create: true } | null;

export type EmployeeRow = {
  key: string;
  name: string;
  companyCode?: string;
  companyName: string;
  hireDate?: string;
  birthDate?: string;
  employeeNo?: string;
  /** 같은 이름의 직원이 명부에 여러 명 */
  sameName: boolean;
};

export type MappingResult = {
  /** 명세서를 만들 직원. row.name은 담당자가 고친 이름(안 고쳤으면 파일 그대로), row.key는 파일에서 읽은 그대로 */
  employees: { row: EmployeeRow; choice: Exclude<EmployeeChoice, null> }[];
  /** 잘못 읽혀서 지운 직원 줄 (row.key). 이번 명세서에서만 뺀다 */
  removedEmployees: string[];
  /** 기본 관리 '엑셀 항목 연결'에 더할 연결 */
  links: ItemLink[];
  /** 이번 명세서에서만 뺄 항목 이름 (파일 표기 그대로). 저장하지 않는다 */
  removedItems: string[];
  /** 항목 이름을 고친 것: 파일 표기(normalizeLabel) → 명세서에 보일 이름. 저장하지 않는다 */
  itemLabels: Record<string, string>;
};

/** 같은 사람이 여러 달·여러 파일에 나와도 한 줄로 */
export const employeeKeyOf = (b: Pick<PayrollBatch, "companyCode" | "companyName">, e: { name: string; employeeNo?: string }) =>
  `${b.companyCode ?? b.companyName}|${normName(e.name)}|${e.employeeNo ?? ""}`;

const TAX_FREE_DEFAULT: PayCategory[] = ["식대", "차량유지비"];

type ItemRow = {
  key: string;
  label: string;
  side: "earning" | "deduction";
  /** 사전(기본 + 내가 연결해 둔 것)에서 찾은 항목 */
  auto?: PayCategory | "무시";
  taxFree?: boolean;
};

function collectEmployees(batches: PayrollBatch[]): { row: EmployeeRow; initial: EmployeeChoice }[] {
  const seen = new Map<string, { row: EmployeeRow; initial: EmployeeChoice }>();
  for (const b of batches) {
    for (const e of b.employees) {
      const key = employeeKeyOf(b, e);
      if (seen.has(key)) continue;
      const m = e.match;
      const initial: EmployeeChoice =
        m?.status === "matched" && m.memberId ? { memberId: m.memberId } : m?.status === "ambiguous" ? null : { create: true };
      seen.set(key, {
        row: {
          key,
          name: e.name,
          companyCode: b.companyCode,
          companyName: b.companyName,
          hireDate: e.hireDate,
          birthDate: e.birthDate,
          employeeNo: e.employeeNo,
          sameName: m?.status === "ambiguous",
        },
        initial,
      });
    }
  }
  return [...seen.values()];
}

function collectItems(batches: PayrollBatch[]): ItemRow[] {
  const seen = new Map<string, ItemRow>();
  const add = (label: string, side: ItemRow["side"]) => {
    const key = normalizeLabel(label);
    if (!key || seen.has(key)) return;
    const role = lookupRole(label);
    const auto =
      role?.kind === "earning" || role?.kind === "deduction" ? role.category : role?.kind === "ignore" ? ("무시" as const) : undefined;
    seen.set(key, { key, label, side, auto, taxFree: role?.kind === "earning" ? role.taxFree : undefined });
  };
  for (const b of batches)
    for (const e of b.employees) {
      // 지급 항목 열 없이 지급총액만 있는 표(일용직 등)는 정리할 때 '일용근로 지급액' 한 줄을 만든다.
      // 파일의 열이 아니라 연결해도 바뀌지 않으므로 보여 주지 않는다 (parser/extract.ts)
      const made = e.issues.some((x) => x.code === "UNKNOWN_ITEM" && x.level === "info" && x.field === "earnings.0");
      e.earnings.forEach((i, n) => !(made && n === 0) && add(i.label, "earning"));
      e.deductions.forEach((i) => add(i.label, "deduction"));
    }
  return [...seen.values()];
}

const dateOrDash = (d?: string) => d || "-";

/** 항목 이름으로 사전(기본 + 내가 연결해 둔 것)을 찾는다. 이름을 고치면 고친 이름으로 다시 찾는다 */
function autoFor(label: string): { auto?: PayCategory | "무시"; taxFree?: boolean } {
  const role = lookupRole(label);
  if (role?.kind === "earning") return { auto: role.category, taxFree: role.taxFree };
  if (role?.kind === "deduction") return { auto: role.category };
  if (role?.kind === "ignore") return { auto: "무시" };
  return {};
}

/**
 * 직원 연결·수당 매핑을 보여 주지 않고 넘어가도 되는지 본다. 넘어가도 되면 '아무것도 안 고친' 결과를 돌려준다.
 * - 직원: 전원이 명부의 한 사람과 이미 이어져 있고(신규 생성·동명 없음)
 * - 항목: 전부 사전(기본 + 내가 연결해 둔 것)으로 이어질 때
 * AI 추천이 필요한 항목이 있으면 사람이 확인해야 하므로 null을 돌려준다.
 */
export function autoMapping(batches: PayrollBatch[]): { result: MappingResult; employeeCount: number; itemCount: number } | null {
  const employees = collectEmployees(batches);
  const items = collectItems(batches);
  if (employees.length === 0) return null;
  const rows: MappingResult["employees"] = [];
  for (const { row, initial } of employees) {
    if (row.sameName || !initial || !("memberId" in initial)) return null;
    rows.push({ row, choice: initial });
  }
  if (items.some((i) => !i.auto)) return null;
  return { result: { employees: rows, removedEmployees: [], links: [], removedItems: [], itemLabels: {} }, employeeCount: rows.length, itemCount: items.length };
}

export function MappingSteps({
  batches,
  roster,
  onCancel,
  onDone,
}: {
  batches: PayrollBatch[];
  roster: JaberEmployee[];
  onCancel: () => void;
  onDone: (r: MappingResult) => void;
}) {
  const [step, setStep] = useState<3 | 4>(3);
  const employees = useMemo(() => collectEmployees(batches), [batches]);
  const items = useMemo(() => collectItems(batches), [batches]);
  const [choices, setChoices] = useState<Record<string, EmployeeChoice>>(() =>
    Object.fromEntries(employees.map((e) => [e.row.key, e.initial])),
  );
  // 잘못 읽힌 경우를 고치는 값: 고친 이름, 지운 줄 (직원·항목 모두 row.key / item.key 기준)
  const [names, setNames] = useState<Record<string, string>>({});
  const [removedEmp, setRemovedEmp] = useState<Set<string>>(() => new Set());
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [removedItem, setRemovedItem] = useState<Set<string>>(() => new Set());
  /** 담당자가 직접 고른 직원 연결 (이름을 고쳐도 바꾸지 않는다) */
  const [userPicked, setUserPicked] = useState<Set<string>>(() => new Set());
  const nameOf = (r: EmployeeRow) => names[r.key] ?? r.name;
  const labelOf = (i: ItemRow) => labels[i.key] ?? i.label;
  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };

  /** 직원 이름을 고치면 명부에서 고친 이름으로 다시 찾아 본다 (자동으로 고른 경우만 바꾼다) */
  function renameEmployee(row: EmployeeRow, value: string) {
    const name = value.trim();
    if (!name) return;
    setNames((p) => {
      const next = { ...p };
      if (name === row.name) delete next[row.key];
      else next[row.key] = name;
      return next;
    });
    if (userPicked.has(row.key)) return; // 담당자가 직접 고른 연결은 그대로
    const initial = employees.find((e) => e.row.key === row.key)?.initial ?? null;
    if (name === row.name) return setChoices((p) => ({ ...p, [row.key]: initial }));
    const same = roster.filter((s) => s.companyCode === row.companyCode && normName(s.name) === normName(name));
    setChoices((p) => ({ ...p, [row.key]: same.length === 1 ? { memberId: same[0].memberId } : same.length > 1 ? null : { create: true } }));
  }
  // 수당 매핑: 담당자가 고른 값 (없으면 사전 값)
  const [picked, setPicked] = useState<Record<string, { category: PayCategory | "무시"; taxFree?: boolean; by: "user" | "ai" }>>({});
  const [ai, setAi] = useState<{ state: "idle" | "loading" | "done" | "off" | "error"; message?: string; byKey: Record<string, AiMapSuggestion> }>({
    state: "idle",
    byKey: {},
  });

  const liveItems = items.filter((i) => !removedItem.has(i.key));
  const unlinked = liveItems.filter((i) => !autoFor(labelOf(i)).auto);

  async function askAi() {
    if (unlinked.length === 0) return;
    setAi((a) => ({ ...a, state: "loading", message: undefined }));
    // 고친 이름이 있으면 고친 이름으로 묻고, 답은 항목 key로 돌려놓는다
    const sent = new Map(unlinked.map((i) => [normalizeLabel(labelOf(i)), i.key]));
    try {
      const res = await fetch("/api/ai-map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: unlinked.map((i) => ({ label: labelOf(i), side: i.side })) }),
      });
      if (res.status === 501) return setAi((a) => ({ ...a, state: "off" }));
      if (!res.ok) {
        const message = (await res.text()) || "AI 추천을 받지 못했어요.";
        return setAi((a) => ({ ...a, state: "error", message }));
      }
      const { items: got } = (await res.json()) as { items: AiMapSuggestion[] };
      const byKey: Record<string, AiMapSuggestion> = {};
      for (const s of got) {
        const key = sent.get(normalizeLabel(s.label));
        if (key) byKey[key] = s;
      }
      setAi({ state: "done", byKey });
      // 아직 담당자가 고르지 않은 칸에는 AI 추천을 미리 채운다 (담당자가 보고 바꿀 수 있다)
      setPicked((p) => {
        const next = { ...p };
        for (const i of unlinked) {
          const s = byKey[i.key];
          if (s && !next[i.key]) next[i.key] = { category: s.category as PayCategory | "무시", taxFree: s.taxFree, by: "ai" };
        }
        return next;
      });
    } catch {
      setAi((a) => ({ ...a, state: "error", message: "인터넷 연결을 확인하고 다시 눌러 주세요." }));
    }
  }

  // 수당 매핑 단계에 처음 들어오면 미연결 항목을 AI에게 한 번 물어본다
  useEffect(() => {
    if (step === 4 && ai.state === "idle" && unlinked.length > 0) void askAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 단계에 들어올 때 한 번만
  }, [step]);

  const liveEmployees = employees.filter((e) => !removedEmp.has(e.row.key));
  const undecided = liveEmployees.filter((e) => choices[e.row.key] === null).length;
  const linkedCount = liveEmployees.filter((e) => {
    const c = choices[e.row.key];
    return c && "memberId" in c;
  }).length;
  const createCount = liveEmployees.filter((e) => {
    const c = choices[e.row.key];
    return c && "create" in c;
  }).length;

  const categoryOf = (i: ItemRow) => picked[i.key]?.category ?? autoFor(labelOf(i)).auto;
  const autoCount = liveItems.filter((i) => autoFor(labelOf(i)).auto && !picked[i.key]).length;
  const missing = liveItems.filter((i) => !categoryOf(i));

  function finish() {
    const links: ItemLink[] = [];
    for (const i of liveItems) {
      const p = picked[i.key];
      const cat = categoryOf(i);
      // 파일 표기 그대로는 사전에 없던 것만 저장한다 (이름을 고쳐서 자동 연결된 것도 파일 표기로 저장해 다음 달에 바로 잇는다)
      if (!cat || cat === i.auto) continue;
      const taxFree = p ? (p.taxFree ?? TAX_FREE_DEFAULT.includes(cat as PayCategory)) : autoFor(labelOf(i)).taxFree;
      links.push({ label: i.label, category: cat, ...(taxFree && cat !== "무시" ? { taxFree: true } : {}) });
    }
    const itemLabels: Record<string, string> = {};
    for (const i of liveItems) if (labels[i.key]) itemLabels[i.key] = labels[i.key];
    onDone({
      employees: liveEmployees.map((e) => ({ row: { ...e.row, name: nameOf(e.row) }, choice: choices[e.row.key] ?? { create: true } })),
      removedEmployees: [...removedEmp],
      links,
      removedItems: items.filter((i) => removedItem.has(i.key)).map((i) => i.label),
      itemLabels,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <StepHeader step={step} />

      <section className="flex flex-col gap-5 rounded-3xl border bg-white p-5 sm:p-8">
        {step === 3 ? (
          <>
            <div className="flex flex-wrap justify-end gap-2">
              <Chip tone="blue">연결 {linkedCount}명</Chip>
              <Chip tone="gray">신규 {createCount}명</Chip>
              {undecided > 0 && <Chip tone="red">확인 필요 {undecided}명</Chip>}
            </div>
            <div className="flex gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-sm text-amber-950">
              <AlertCircle className="mt-0.5 size-5 shrink-0 text-amber-500" />
              <div className="flex flex-col gap-1">
                <p className="font-semibold">급여대장의 직원을 임직원 명부와 연결해 주세요.</p>
                <ul className="list-disc space-y-0.5 pl-4 text-amber-900">
                  <li>명부에 있는 직원은 자동으로 연결되고, 없으면 &apos;신규 생성&apos;으로 명부에 새로 등록돼요.</li>
                  <li>
                    <b>&apos;동명&apos; 표시</b>는 같은 이름의 직원이 여러 명이라는 뜻이에요. 생년월일·회원번호를 보고 맞는 직원을 골라 주세요.
                  </li>
                  <li>이름이 잘못 읽혔으면 연필을 눌러 고치고, 직원이 아닌 줄은 휴지통으로 지워 주세요.</li>
                  <li>
                    <b>처음 한 번만 확인하면 돼요.</b> 다음 달부터는 직원과 항목이 모두 자동으로 연결될 때 이 단계 없이 바로 급여대장으로 넘어가요.
                  </li>
                </ul>
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border">
              <div className="hidden grid-cols-[1.2fr_1fr_2fr_2.5rem] gap-4 bg-neutral-50 px-5 py-3 text-sm font-semibold text-neutral-600 sm:grid">
                <span>직원명</span>
                <span>입사일</span>
                <span>연결할 직원</span>
                <span className="sr-only">삭제</span>
              </div>
              {employees.map(({ row }) => {
                const name = nameOf(row);
                if (removedEmp.has(row.key))
                  return (
                    <RemovedRow
                      key={row.key}
                      text={name}
                      hint="이번 명세서에서 빼요"
                      onUndo={() => setRemovedEmp((p) => toggle(p, row.key))}
                    />
                  );
                const staff = roster.filter((s) => s.companyCode === row.companyCode);
                const same = staff.filter((s) => normName(s.name) === normName(name));
                const others = staff.filter((s) => normName(s.name) !== normName(name));
                const c = choices[row.key];
                const value = c === null ? "" : "create" in c ? "__new" : c.memberId;
                return (
                  <div
                    key={row.key}
                    className={`grid grid-cols-[1fr_auto] gap-2 border-t px-5 py-4 first:border-t-0 sm:grid-cols-[1.2fr_1fr_2fr_2.5rem] sm:items-center sm:gap-4 ${
                      c === null ? "bg-rose-50/60" : ""
                    }`}
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
                      <EditableText value={name} original={row.name} label="직원 이름" onSave={(v) => renameEmployee(row, v)} />
                      {(row.sameName || same.length > 1) && <Chip tone="amber">동명</Chip>}
                    </span>
                    <DeleteButton label={`${name} 줄 지우기`} className="sm:order-last" onClick={() => setRemovedEmp((p) => toggle(p, row.key))} />
                    <span className="col-span-2 text-sm text-muted-foreground sm:col-span-1">
                      <span className="sm:hidden">입사일 </span>
                      {dateOrDash(row.hireDate)}
                    </span>
                    <select
                      aria-label={`${name} 연결할 직원`}
                      value={value}
                      onChange={(e) => {
                        setUserPicked((p) => new Set(p).add(row.key));
                        setChoices((p) => ({
                          ...p,
                          [row.key]: e.target.value === "__new" ? { create: true } : e.target.value ? { memberId: e.target.value } : null,
                        }));
                      }}
                      className={`col-span-2 h-11 w-full rounded-lg border bg-white px-3 text-sm outline-none focus:border-indigo-400 sm:col-span-1 ${
                        c === null ? "border-rose-300" : ""
                      }`}
                    >
                      {c === null && <option value="">직원을 골라 주세요</option>}
                      <option value="__new">신규 생성</option>
                      {same.length > 0 && (
                        <optgroup label="같은 이름">
                          {same.map((s) => (
                            <option key={s.memberId} value={s.memberId}>
                              {staffLabel(s)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {others.length > 0 && (
                        <optgroup label="다른 직원">
                          {others.map((s) => (
                            <option key={s.memberId} value={s.memberId}>
                              {staffLabel(s)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap justify-end gap-2">
              <Chip tone="blue">자동 연결 {autoCount}</Chip>
              {liveItems.length - autoCount - missing.length > 0 && (
                <Chip tone="violet">직접·AI 연결 {liveItems.length - autoCount - missing.length}</Chip>
              )}
              {missing.length > 0 && <Chip tone="red">미연결 {missing.length}</Chip>}
              {removedItem.size > 0 && <Chip tone="gray">삭제 {removedItem.size}</Chip>}
              <Chip tone="gray">전체 {liveItems.length}</Chip>
            </div>

            {missing.length > 0 ? (
              <Notice>
                연결되지 않은 항목이 {missing.length}건 있어요. 그대로 두면 지급은 &apos;기타지급&apos;, 공제는 &apos;기타공제&apos;로 들어가요.
              </Notice>
            ) : (
              <Notice>모든 항목이 연결됐어요. 여기서 고른 연결은 저장돼서 다음 달부터 자동으로 연결돼요.</Notice>
            )}
            <p className="-mt-2 text-sm text-muted-foreground">
              항목 이름이 잘못 읽혔으면 연필을 눌러 고치고, 급여 항목이 아닌 줄은 휴지통으로 지워 주세요. 고친 이름과 지운 줄은 이번 명세서에만 적용돼요.
            </p>

            {unlinked.length > 0 && <AiBar state={ai.state} message={ai.message} onRetry={() => void askAi()} />}

            <div className="overflow-hidden rounded-2xl border">
              <div className="hidden grid-cols-[1fr_2fr_2.5rem] gap-4 bg-neutral-50 px-5 py-3 text-sm font-semibold text-neutral-600 sm:grid">
                <span>엑셀 항목</span>
                <span>연결할 계정과목</span>
                <span className="sr-only">삭제</span>
              </div>
              {items.map((i) => {
                const label = labelOf(i);
                if (removedItem.has(i.key))
                  return (
                    <RemovedRow key={i.key} text={label} hint="이번 명세서에서 빼요" onUndo={() => setRemovedItem((p) => toggle(p, i.key))} />
                  );
                const auto = autoFor(label).auto;
                const p = picked[i.key];
                const cat = categoryOf(i);
                const s = ai.byKey[i.key];
                const tag = !cat ? "missing" : p?.by === "ai" ? "ai" : p ? "user" : "auto";
                return (
                  <div
                    key={i.key}
                    className={`grid grid-cols-[1fr_auto] gap-2 border-t px-5 py-4 first:border-t-0 sm:grid-cols-[1fr_2fr_2.5rem] sm:items-center sm:gap-4 ${
                      tag === "missing" ? "bg-rose-50/60" : tag === "ai" ? "bg-violet-50/50" : tag === "auto" ? "bg-sky-50/40" : ""
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <EditableText
                        value={label}
                        original={i.label}
                        label="항목 이름"
                        onSave={(v) =>
                          setLabels((prev) => {
                            const next = { ...prev };
                            if (v === i.label) delete next[i.key];
                            else next[i.key] = v;
                            return next;
                          })
                        }
                      />
                      <span className="text-xs text-muted-foreground">{i.side === "earning" ? "지급" : "공제"}</span>
                      {tag === "auto" && (
                        <Chip tone="blue">
                          <Check className="size-3.5" /> 자동 연결
                        </Chip>
                      )}
                      {tag === "ai" && (
                        <Chip tone="violet">
                          <Sparkles className="size-3.5" /> AI 추천
                        </Chip>
                      )}
                      {tag === "user" && <Chip tone="gray">직접 선택</Chip>}
                      {tag === "missing" && (
                        <Chip tone="red">
                          <AlertCircle className="size-3.5" /> 미연결
                        </Chip>
                      )}
                    </div>
                    <DeleteButton label={`${label} 항목 지우기`} className="sm:order-last" onClick={() => setRemovedItem((p) => toggle(p, i.key))} />
                    <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
                      <select
                        aria-label={`${label} 연결할 계정과목`}
                        value={cat ?? ""}
                        onChange={(e) =>
                          setPicked((prev) => {
                            const v = e.target.value as PayCategory | "무시" | "";
                            const next = { ...prev };
                            if (!v || v === auto) delete next[i.key];
                            else next[i.key] = { category: v, taxFree: TAX_FREE_DEFAULT.includes(v as PayCategory) || undefined, by: "user" };
                            return next;
                          })
                        }
                        className={`h-11 w-full rounded-lg border bg-white px-3 text-sm outline-none focus:border-indigo-400 ${
                          tag === "missing" ? "border-rose-300 text-muted-foreground" : ""
                        }`}
                      >
                        {!cat && <option value="">계정과목을 선택해 주세요</option>}
                        <CategoryOptions />
                      </select>
                      {s && (tag === "ai" || (tag === "user" && p?.category !== s.category)) && (
                        <p className="flex items-start gap-1.5 text-xs text-violet-800">
                          <Sparkles className="mt-0.5 size-3 shrink-0" />
                          <span>
                            AI: {s.category}
                            {s.confidence === "낮음" ? " (확신 낮음)" : ""} · {s.reason}
                            {tag === "user" && (
                              <button
                                type="button"
                                className="ml-1 font-semibold underline"
                                onClick={() =>
                                  setPicked((prev) => ({
                                    ...prev,
                                    [i.key]: { category: s.category as PayCategory | "무시", taxFree: s.taxFree, by: "ai" },
                                  }))
                                }
                              >
                                추천대로
                              </button>
                            )}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button variant="outline" size="lg" onClick={() => (step === 3 ? onCancel() : setStep(3))}>
          <ArrowLeft /> {step === 3 ? "파일 다시 고르기" : "이전"}
        </Button>
        {step === 3 ? (
          <Button size="lg" disabled={undecided > 0 || liveEmployees.length === 0} onClick={() => setStep(4)}>
            {liveEmployees.length === 0 ? "직원이 없어요" : undecided > 0 ? `직원 ${undecided}명을 골라 주세요` : "다음: 수당 매핑"} <ArrowRight />
          </Button>
        ) : (
          <Button size="lg" disabled={ai.state === "loading"} onClick={finish}>
            급여대장 등록 <ArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
}

/** 잘못 읽힌 글자를 고치는 칸: 연필을 누르면 입력칸이 되고, Enter·바깥 누르기로 저장, Esc로 취소 */
function EditableText({ value, original, label, onSave }: { value: string; original: string; label: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    const save = () => {
      const v = draft.trim();
      if (v) onSave(v);
      setDraft(null);
    };
    return (
      <input
        autoFocus
        aria-label={`${label} 고치기`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-9 w-full max-w-56 rounded-lg border border-indigo-400 bg-white px-2.5 text-[15px] font-medium outline-none"
      />
    );
  }
  return (
    <>
      <span className="font-medium">{value}</span>
      <button
        type="button"
        aria-label={`${label} 고치기`}
        title="이름 고치기"
        onClick={() => setDraft(value)}
        className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
      >
        <Pencil className="size-3.5" />
      </button>
      {value !== original && (
        <span className="text-xs text-muted-foreground" title={`파일 표기: ${original}`}>
          (파일: {original})
        </span>
      )}
    </>
  );
}

function DeleteButton({ label, className, onClick }: { label: string; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title="지우기"
      onClick={onClick}
      className={`justify-self-end rounded-lg p-2 text-neutral-400 hover:bg-rose-50 hover:text-rose-600 ${className ?? ""}`}
    >
      <Trash2 className="size-4" />
    </button>
  );
}

function RemovedRow({ text, hint, onUndo }: { text: string; hint: string; onUndo: () => void }) {
  return (
    <div className="flex items-center gap-3 border-t bg-neutral-50 px-5 py-3 text-sm first:border-t-0">
      <span className="font-medium text-neutral-400 line-through">{text}</span>
      <span className="flex-1 text-muted-foreground">{hint}</span>
      <Button size="sm" variant="outline" onClick={onUndo}>
        <Undo2 /> 되돌리기
      </Button>
    </div>
  );
}

function staffLabel(s: JaberEmployee) {
  return [s.name, `회원번호 ${s.memberId}`, s.birthDate && `생년월일 ${s.birthDate}`].filter(Boolean).join(" · ");
}

function CategoryOptions() {
  return (
    <>
      <optgroup label="지급">
        {EARNING_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </optgroup>
      <optgroup label="공제">
        {DEDUCTION_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </optgroup>
      <optgroup label="그 밖">
        <option value="무시">명세서에서 빼기</option>
      </optgroup>
    </>
  );
}

/** 이 두 단계 중 어디인지만 보여 준다 (앱 전체 단계 번호와 섞이지 않게 숫자는 쓰지 않는다) */
function StepHeader({ step }: { step: 3 | 4 }) {
  const steps = [
    { n: 3, title: "직원 연결" },
    { n: 4, title: "수당 매핑" },
  ] as const;
  return (
    <ol className="flex items-center gap-2 text-sm sm:gap-3">
      {steps.map((s, i) => {
        const now = s.n === step;
        const done = s.n < step;
        return (
          <li key={s.n} className="flex items-center gap-2 sm:gap-3">
            {i > 0 && <ChevronRight className="size-4 text-neutral-300" />}
            <span
              aria-current={now ? "step" : undefined}
              className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 font-semibold ${
                now ? "bg-indigo-600 text-white" : done ? "bg-indigo-50 text-indigo-700" : "bg-neutral-100 text-neutral-500"
              }`}
            >
              {done && <Check className="size-4" />}
              {s.title}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function AiBar({ state, message, onRetry }: { state: string; message?: string; onRetry: () => void }) {
  if (state === "off") return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-violet-50 px-5 py-3 text-sm text-violet-900">
      {state === "loading" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
      <span className="flex-1">
        {state === "loading" && "AI가 미연결 항목의 이름을 보고 계정과목을 추천하는 중이에요…"}
        {state === "done" && "AI가 미연결 항목에 계정과목을 추천했어요. 맞는지 보고 필요하면 바꿔 주세요. (직원 이름·금액은 보내지 않아요)"}
        {state === "error" && (message ?? "AI 추천을 받지 못했어요.")}
        {state === "idle" && "AI에게 미연결 항목의 계정과목을 추천받을 수 있어요."}
      </span>
      {(state === "error" || state === "done" || state === "idle") && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RotateCw /> {state === "done" ? "다시 추천받기" : "AI 추천받기"}
        </Button>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-sky-50 px-5 py-3 text-sm text-sky-950">
      <Info className="mt-0.5 size-4 shrink-0 text-sky-600" />
      {children}
    </p>
  );
}

const TONES = {
  blue: "bg-sky-100 text-sky-800",
  gray: "bg-neutral-100 text-neutral-700",
  red: "bg-rose-100 text-rose-700",
  amber: "bg-amber-100 text-amber-800",
  violet: "bg-violet-100 text-violet-800",
} as const;

function Chip({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}
