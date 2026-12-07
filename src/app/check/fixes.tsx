"use client";
// 사장님이 직접 알 수 있는 사소한 것만 여기서 고친다: 이름이 명부와 다름, 지급일 없음, 항목 분류.
// 금액이 안 맞는 것은 급여대장을 만든 세무사·노무사만 알 수 있어서 여기가 아니라 문의 글로 보낸다.
import { useState } from "react";
import Link from "next/link";
import { Check, Pencil } from "lucide-react";
import { addLog, updateReview } from "@/app/review/review-store";
import { normName } from "@/lib/jaber-match";
import { rosterStore } from "@/lib/hr-store";
import { checkEmployee } from "@/lib/parser/checks";
import { explainMismatches, hintContextOf, type HintFix } from "@/lib/parser/mismatch-hints";
import { withFrom } from "@/components/common/return-bar";
import { briefIssue } from "@/lib/accountant-mail";
import type { Issue } from "@/types/payroll";
import { DEDUCTION_CATEGORIES, EARNING_CATEGORIES, type EmployeePay, type PayCategory, type PayrollBatch } from "@/types/payroll";
import type { JaberEmployee } from "@/lib/jaber-db";

const MATCH_CODES = ["MATCH_NOT_FOUND", "MATCH_AMBIGUOUS", "NO_CONSENT"];
const TAX_FREE: PayCategory[] = ["식대", "차량유지비"];

export type Fix =
  | { kind: "name"; e: EmployeePay; companyCode?: string }
  | { kind: "payDate"; b: PayrollBatch }
  | { kind: "category"; e: EmployeePay; group: "earnings" | "deductions"; idx: number };

export function fixKey(f: Fix): string {
  return f.kind === "name" ? `n:${f.e.id}` : f.kind === "payDate" ? `d:${f.b.id}` : `c:${f.e.id}:${f.group}.${f.idx}`;
}

/** '잘 모르겠어요'를 눌렀을 때 세무사 문의 글에 들어갈 문장 */
export function askText(f: Fix): string {
  if (f.kind === "name") return `${f.e.name} 님이 직원 명단에 없습니다. 어떤 직원인지 확인 부탁드립니다.`;
  if (f.kind === "payDate") return "급여대장에 지급일이 없습니다. 지급일을 알려 주시기 바랍니다.";
  const it = f.e[f.group][f.idx];
  return `${f.e.name} 님의 '${it.label}'(${it.amount.toLocaleString("ko-KR")}원) 항목이 어떤 항목인지 확인 부탁드립니다.`;
}

/** 사장님이 직접 고칠 수 있는 항목 목록 */
export function fixesOf(b: PayrollBatch): Fix[] {
  const out: Fix[] = [];
  if (b.issues.some((i) => i.code === "NO_PAY_DATE")) out.push({ kind: "payDate", b });
  for (const e of b.employees) {
    if (e.issues.some((i) => i.code === "MATCH_NOT_FOUND" || i.code === "MATCH_AMBIGUOUS")) out.push({ kind: "name", e, companyCode: b.companyCode });
    for (const i of e.issues) {
      const m = i.code === "UNKNOWN_ITEM" && i.level === "warning" ? i.field?.match(/^(earnings|deductions)\.(\d+)$/) : null;
      if (m) out.push({ kind: "category", e, group: m[1] as "earnings" | "deductions", idx: Number(m[2]) });
    }
  }
  return out;
}

function mapEmployee(id: string, fn: (e: EmployeePay) => void, log: Parameters<typeof addLog>[1]) {
  updateReview((s) => ({
    ...s,
    batches: s.batches.map((b) => ({
      ...b,
      employees: b.employees.map((e) => {
        if (e.id !== id) return e;
        const c = JSON.parse(JSON.stringify(e)) as EmployeePay;
        fn(c);
        return c;
      }),
    })),
    history: addLog(s.history, { ...log, employeeId: id }),
  }));
}

function pickPerson(e: EmployeePay, s: JaberEmployee) {
  mapEmployee(
    e.id,
    (c) => {
      c.name = s.name;
      c.match = { status: "matched", memberId: s.memberId, phone: s.phone, email: s.email, kakaoConsent: s.kakaoConsent };
      c.issues = c.issues.filter((i) => !MATCH_CODES.includes(i.code));
      if (!s.kakaoConsent) c.issues.push({ level: "info", code: "NO_CONSENT", message: "알림톡 수신에 동의하지 않은 직원이에요. 메일로 보내거나 따로 전달해 주세요." });
    },
    { employeeName: e.name, field: "name", kind: "name", label: "직원 이름", before: e.name, after: s.name },
  );
}

function setCategory(e: EmployeePay, group: "earnings" | "deductions", idx: number, category: PayCategory) {
  const before = e[group][idx].category;
  mapEmployee(
    e.id,
    (c) => {
      const it = c[group][idx];
      it.category = category;
      if (group === "earnings") {
        if (TAX_FREE.includes(category)) it.taxFree = true;
        else delete it.taxFree;
      }
      c.issues = c.issues.filter((i) => !(i.code === "UNKNOWN_ITEM" && i.field === `${group}.${idx}`));
    },
    { employeeName: e.name, field: `${group}.${idx}`, kind: "category", label: `${e[group][idx].label} 분류`, before, after: category },
  );
}

function setPayDate(b: PayrollBatch, v: string) {
  if (!v) return;
  updateReview((s) => ({
    ...s,
    batches: s.batches.map((x) => (x.id === b.id ? { ...x, payDate: v, issues: x.issues.filter((i) => i.code !== "NO_PAY_DATE") } : x)),
    history: addLog(s.history, { employeeName: b.companyName, field: "payDate", kind: "payDate", label: "지급일", before: b.payDate ?? null, after: v }),
  }));
}

function Row({ title, children, onAsk }: { title: string; children: React.ReactNode; onAsk?: () => void }) {
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <p className="font-semibold">{title}</p>
      {children}
      {onAsk && (
        <button type="button" onClick={onAsk} className="self-start text-sm text-muted-foreground underline underline-offset-2">
          잘 모르겠어요 · 세무사에게 물어볼게요
        </button>
      )}
    </li>
  );
}

const chip = "rounded-full border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50 active:scale-[0.98]";

function NameFix({ e, companyCode, onAsk }: { e: EmployeePay; companyCode?: string; onAsk: () => void }) {
  const roster = (rosterStore.use() ?? []).filter((s) => !companyCode || s.companyCode === companyCode);
  const [typed, setTyped] = useState("");
  const [editing, setEditing] = useState(false);
  const cands = e.match?.status === "ambiguous" ? roster.filter((s) => (e.match?.candidates ?? []).includes(s.memberId)) : roster;
  // 같은 이름으로 쓰이는 직원이 없는 이름이라 그냥 고르게 한다. 많으면 입력으로 좁힌다
  const shown = cands.filter((s) => !typed || normName(s.name).includes(normName(typed)));
  return (
    <Row title={`'${e.name}' 님이 직원 명단에 없어요`} onAsk={onAsk}>
      <p className="text-sm text-muted-foreground">누구예요? 맞는 분을 눌러 주세요.</p>
      {(cands.length > 6 || editing) && (
        <input
          value={typed}
          onChange={(ev) => setTyped(ev.target.value)}
          placeholder="이름으로 찾기"
          className="h-11 rounded-xl border border-neutral-300 px-3 text-base"
        />
      )}
      <div className="flex flex-wrap gap-2">
        {shown.slice(0, 8).map((s) => (
          <button key={s.memberId} type="button" className={chip} onClick={() => pickPerson(e, s)}>
            {s.name}
          </button>
        ))}
        {shown.length === 0 && <span className="text-sm text-muted-foreground">찾는 분이 없어요.</span>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {cands.length <= 6 && !editing && (
          <button type="button" className="inline-flex items-center gap-1 underline underline-offset-2" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" /> 이름으로 찾기
          </button>
        )}
        <Link href={withFrom("/employees", "check")} className="underline underline-offset-2">
          새로 들어온 직원이에요 (직원 등록)
        </Link>
      </div>
    </Row>
  );
}

function CategoryFix({ f, onAsk }: { f: Extract<Fix, { kind: "category" }>; onAsk: () => void }) {
  const item = f.e[f.group][f.idx];
  const list: readonly PayCategory[] = f.group === "earnings" ? EARNING_CATEGORIES : DEDUCTION_CATEGORIES;
  return (
    <Row title={`${f.e.name} · ${item.label}은(는) 어떤 항목이에요?`} onAsk={onAsk}>
      <p className="text-sm text-muted-foreground">지금은 &lsquo;{item.category}&rsquo;(으)로 넣었어요. 맞으면 그대로 눌러 주세요.</p>
      <div className="flex flex-wrap gap-2">
        {[item.category, ...list.filter((c) => c !== item.category)].map((c, i) => (
          <button key={c} type="button" className={i === 0 ? `${chip} border-emerald-500 bg-emerald-50` : chip} onClick={() => setCategory(f.e, f.group, f.idx, c)}>
            {i === 0 && <Check className="mr-1 inline size-4 text-emerald-600" />}
            {c}
          </button>
        ))}
      </div>
    </Row>
  );
}

function PayDateFix({ b, onAsk }: { b: PayrollBatch; onAsk: () => void }) {
  return (
    <Row title="급여를 언제 주셨어요?" onAsk={onAsk}>
      <input type="date" className="h-12 w-full max-w-xs rounded-xl border border-neutral-300 px-3 text-base" onChange={(ev) => setPayDate(b, ev.target.value)} />
    </Row>
  );
}

/** 사장님이 직접 고칠 수 있는 것들. 하나씩 고르면 목록에서 사라진다 */
export function FixList({ fixes, onAsk }: { fixes: Fix[]; onAsk: (f: Fix) => void }) {
  if (fixes.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-bold">직접 확인해 주세요</h2>
      <ul className="flex flex-col divide-y overflow-hidden rounded-2xl bg-white ring-1 ring-neutral-200">
        {fixes.map((f) =>
          f.kind === "name" ? (
            <NameFix key={`n${f.e.id}`} e={f.e} companyCode={f.companyCode} onAsk={() => onAsk(f)} />
          ) : f.kind === "payDate" ? (
            <PayDateFix key={`d${f.b.id}`} b={f.b} onAsk={() => onAsk(f)} />
          ) : (
            <CategoryFix key={`c${f.e.id}${f.group}${f.idx}`} f={f} onAsk={() => onAsk(f)} />
          ),
        )}
      </ul>
    </section>
  );
}

// ---------- 사장님이 아는 숫자는 여기서 바로 고친다 ----------

const RECHECK: Issue["code"][] = ["SUM_MISMATCH", "NET_MISMATCH", "RATE_OUT_OF_RANGE", "TAX_FREE_LIMIT"];
const recheck = (e: EmployeePay) => [
  ...checkEmployee(e, { hasTotalEarnings: true, hasTotalDeductions: true, hasNet: true }),
  ...e.issues.filter((i) => !RECHECK.includes(i.code)),
];
const TOTAL_LABEL = { totalEarnings: "지급합계", totalDeductions: "공제합계", netPay: "실지급액" } as const;
type TotalKey = keyof typeof TOTAL_LABEL;

function applyHint(e: EmployeePay, fix: HintFix) {
  if (fix.kind === "total") return setTotal(e, fix.field, fix.amount);
  const cur = fix.kind === "amount" ? e[fix.group][fix.index] : undefined;
  mapEmployee(
    e.id,
    (c) => {
      if (fix.kind === "add") {
        c[fix.group].push({
          label: fix.label,
          category: fix.category,
          amount: fix.amount,
          ...(fix.group === "earnings" && TAX_FREE.includes(fix.category) ? { taxFree: true } : {}),
          source: { text: "담당자가 추가" },
          edited: { before: 0, by: "user" },
        });
      } else {
        const it = c[fix.group][fix.index];
        it.edited = { before: it.edited?.before ?? it.amount, by: "user" };
        it.amount = fix.amount;
      }
      c.issues = recheck(c);
    },
    fix.kind === "add"
      ? { employeeName: e.name, field: `${fix.group}.${e[fix.group].length}`, kind: "add", label: `${fix.label} 항목 추가`, before: null, after: fix.amount }
      : { employeeName: e.name, field: `${fix.group}.${fix.index}`, kind: "amount", label: cur?.label ?? "항목", before: cur?.amount ?? null, after: fix.amount },
  );
}

function setTotal(e: EmployeePay, field: TotalKey, value: number) {
  if (value === e[field]) return;
  mapEmployee(
    e.id,
    (c) => {
      c[field] = value;
      c.issues = recheck(c);
    },
    { employeeName: e.name, field, kind: "total", label: TOTAL_LABEL[field], before: e[field], after: value },
  );
}

/** 숫자가 안 맞는 직원 한 줄. 사장님이 아는 금액이면 '제가 고칠게요'로 바로 고친다 */
export function NumberRow({ e, issues, batches, asked = false }: { e: EmployeePay; issues: Issue[]; batches: PayrollBatch[]; asked?: boolean }) {
  const [open, setOpen] = useState(false);
  const hints = open
    ? explainMismatches(e, hintContextOf(batches, e))
        .flatMap((c) => c.hints)
        .filter((h) => h.fix)
        .slice(0, 3)
    : [];
  return (
    <li className="flex flex-col gap-3 px-5 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="font-semibold text-amber-950">{e.name}</span>
          <span className="text-sm text-amber-900">{issues.map((i) => briefIssue(e, i)).join(" · ")}</span>
        </div>
        <button type="button" onClick={() => setOpen(!open)} className="rounded-full bg-white px-4 py-1.5 text-sm font-medium ring-1 ring-amber-300 hover:bg-amber-100">
          {open ? "닫기" : asked ? "답 받았어요, 고칠게요" : "제가 고칠게요"}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-amber-200">
          {hints.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">이런 것 같아요</p>
              {hints.map((h, n) => (
                <button key={n} type="button" className={`${chip} text-left`} onClick={() => h.fix && applyHint(e, h.fix)}>
                  {h.fixLabel ?? h.text}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">금액을 알고 있다면 직접 적어 주세요</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(TOTAL_LABEL) as TotalKey[]).map((k) => (
                <label key={k} className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {TOTAL_LABEL[k]}
                  <input
                    type="number"
                    inputMode="numeric"
                    defaultValue={e[k]}
                    onBlur={(ev) => ev.target.value !== "" && setTotal(e, k, Number(ev.target.value))}
                    className="h-11 rounded-xl border border-neutral-300 px-3 text-base text-foreground"
                  />
                </label>
              ))}
            </div>
          </div>
          <Link href={withFrom("/review", "check")} className="self-start text-sm text-muted-foreground underline underline-offset-2">
            여기에 없어요 · 항목별로 직접 고치기 ›
          </Link>
        </div>
      )}
    </li>
  );
}
