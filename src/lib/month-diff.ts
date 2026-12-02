// 지난달과 다른 점: 이번 달 급여대장을 같은 사업장의 지난달 명세서와 비교해 확인할 것을 찾는다.
// 숫자가 틀린 것(검산 오류)과 달리, 맞게 계산됐어도 사장님이 한 번 봐야 할 변화를 알려 준다.
//   - 지난달 있던 직원이 빠짐 (퇴사 처리·누락 확인)
//   - 지난달 없던 직원이 생김 (입사 확인)
//   - 월급제 직원의 기본급이 바뀜, 시급제 직원의 시급이 바뀜
//   - 매달 받던 항목이 빠짐 / 새 항목이 생김
//   - 실지급액이 크게 바뀜
// 경고만 하고 명세서 발송은 막지 않는다. 화면 없이 계산만 하는 파일이라 스크립트에서도 쓴다.
import type { EmployeePay, PayCategory, PayItem, PayrollBatch } from "@/types/payroll";

export type DiffLevel = "warning" | "info";

export type DiffNote = {
  level: DiffLevel;
  text: string;
};

export type EmployeeDiff = {
  employeeId: string;
  name: string;
  notes: DiffNote[];
};

export type MonthDiff = {
  /** 비교한 지난달 "2026-10" */
  prevPeriod: string;
  /** 이번 달 직원별 달라진 점 (달라진 점이 있는 직원만) */
  employees: EmployeeDiff[];
  /** 지난달엔 있었는데 이번 달 급여대장에 없는 직원 */
  left: { name: string; netPay: number }[];
};

/** 실지급액이 이만큼(%) 넘게 바뀌면 알려 준다 */
const NET_CHANGE_PCT = 20;
/** 월급제 기본급은 이만큼(%) 넘게 바뀌면 '확인 필요', 그보다 작으면 '참고' */
const BASE_CHANGE_PCT = 10;

/** 빠지면 '확인 필요'인 항목. 나머지(상여·연장·가불금 등)는 달마다 있다 없다 할 수 있어 '참고' */
const STEADY: PayCategory[] = ["기본급", "주휴수당", "식대", "차량유지비", "직책수당", "국민연금", "건강보험", "장기요양보험", "고용보험"];

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const pct = (cur: number, prev: number) => ((cur - prev) / prev) * 100;
const pctText = (p: number) => `${p > 0 ? "+" : ""}${p.toFixed(1)}%`;

/** "2026-11" → "2026-10", "2026-01" → "2025-12" */
export function prevPeriodOf(period: string): string {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "2026-10" → "10월" */
const monthText = (period: string) => `${Number(period.slice(5))}월`;

/** 같은 사업장 안에서 같은 직원인지 맞추는 키들 (자버 회원번호 > 사번 > 이름+생년월일 > 이름) */
function keysOf(e: EmployeePay): string[] {
  const keys: string[] = [];
  if (e.match?.status === "matched" && e.match.memberId) keys.push(`m:${e.match.memberId}`);
  if (e.employeeNo) keys.push(`no:${e.employeeNo}`);
  if (e.birthDate) keys.push(`nb:${e.name}|${e.birthDate}`);
  keys.push(`n:${e.name}`);
  return keys;
}

/** 지난달 직원 중 이번 달 직원과 같은 사람을 찾는다 (한 사람은 한 번만 짝지음). 이번 달 직원 id → 지난달 직원 */
export function pairUp(cur: EmployeePay[], prev: EmployeePay[]): Map<string, EmployeePay> {
  const pairs = new Map<string, EmployeePay>();
  const used = new Set<string>();
  // 확실한 키부터 차례로 짝짓는다 (회원번호로 짝지은 사람이 이름만 같은 다른 사람과 섞이지 않게)
  for (const kind of ["m:", "no:", "nb:", "n:"]) {
    for (const e of cur) {
      if (pairs.has(e.id)) continue;
      const k = keysOf(e).find((x) => x.startsWith(kind));
      if (!k) continue;
      const candidates = prev.filter((p) => !used.has(p.id) && keysOf(p).includes(k));
      if (candidates.length !== 1) continue; // 같은 이름이 둘 이상이면 짝짓지 않는다
      pairs.set(e.id, candidates[0]);
      used.add(candidates[0].id);
    }
  }
  return pairs;
}

/** 지난달 배치에서 이 직원과 같은 사람 (같은 이름이 둘 이상이라 가릴 수 없으면 없음) */
export const prevEmployeeOf = (cur: PayrollBatch, prev: PayrollBatch, employeeId: string): EmployeePay | undefined =>
  pairUp(cur.employees, prev.employees).get(employeeId);

/** 항목을 묶는 기준: 표준 항목으로 묶되, '기타'는 원본 이름으로 나눈다 (가불금·경조회비가 섞이지 않게) */
const groupOf = (it: PayItem) => (it.category === "기타지급" || it.category === "기타공제" ? `${it.category}:${it.label}` : it.category);
const nameOf = (it: PayItem) => (it.category === "기타지급" || it.category === "기타공제" ? it.label : it.category);

function totals(items: PayItem[]): Map<string, { name: string; category: PayCategory; amount: number }> {
  const m = new Map<string, { name: string; category: PayCategory; amount: number }>();
  for (const it of items) {
    const g = groupOf(it);
    const cur = m.get(g) ?? { name: nameOf(it), category: it.category, amount: 0 };
    cur.amount += it.amount;
    m.set(g, cur);
  }
  return m;
}

/** 시급제인지: 고용형태가 시급·일용이거나, 근무정보에 시급이 있으면 */
const isHourly = (e: EmployeePay) => e.employmentType === "시급" || e.employmentType === "일용" || Boolean(e.workInfo?.hourlyWage);

/** 입사일이 그 달이면 "7월 13일" (일할 계산 안내용) */
function hiredIn(e: EmployeePay, period: string): string | null {
  const d = e.hireDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!d || `${d[1]}-${d[2]}` !== period) return null;
  return `${Number(d[2])}월 ${Number(d[3])}일`;
}

function compareEmployee(cur: EmployeePay, prev: EmployeePay, prevPeriod: string): DiffNote[] {
  const notes: DiffNote[] = [];
  const prevMonth = monthText(prevPeriod);
  /** 지난달이 입사한 달이면 지난달 급여는 일할 계산이라 이번 달과 차이가 나는 게 정상이다 */
  const prevHired = hiredIn(prev, prevPeriod);

  // 기본급·시급
  const curItems = totals([...cur.earnings]);
  const prevItems = totals([...prev.earnings]);
  if (isHourly(cur) || isHourly(prev)) {
    const a = cur.workInfo?.hourlyWage;
    const b = prev.workInfo?.hourlyWage;
    if (a && b && a !== b) notes.push({ level: "warning", text: `시급이 ${prevMonth} ${won(b)} → 이번 달 ${won(a)}으로 바뀌었어요.` });
  } else {
    const a = curItems.get("기본급")?.amount ?? 0;
    const b = prevItems.get("기본급")?.amount ?? 0;
    if (a > 0 && b > 0 && a !== b) {
      const p = pct(a, b);
      notes.push(
        prevHired
          ? { level: "info", text: `기본급이 ${prevMonth} ${won(b)} → 이번 달 ${won(a)}으로 바뀌었어요. ${prevMonth}은 입사한 달(${prevHired})이라 일할 계산됐다면 정상이에요.` }
          : {
              level: Math.abs(p) >= BASE_CHANGE_PCT ? "warning" : "info",
              text: `기본급이 ${prevMonth} ${won(b)} → 이번 달 ${won(a)} (${pctText(p)})로 바뀌었어요. 임금 인상·일할 계산이 맞는지 확인하세요.`,
            },
      );
    }
  }

  // 빠진 항목·새 항목 (지급·공제 모두). 실지급액 변동 중 이 항목들로 설명되는 금액도 센다
  let explained = 0;
  const reasons: string[] = [];
  for (const [group, list] of [
    ["지급", [curItems, prevItems]],
    ["공제", [totals(cur.deductions), totals(prev.deductions)]],
  ] as const) {
    const [now, before] = list;
    for (const [k, p] of before) {
      if (p.amount <= 0 || (now.get(k)?.amount ?? 0) > 0) continue;
      if (k === "기본급") continue; // 기본급이 없어진 경우는 시급제 전환 등이라 위에서 따로 보지 않고 아래 실지급액으로 잡힌다
      explained += group === "지급" ? -p.amount : p.amount;
      reasons.push(p.name);
      notes.push({
        level: STEADY.includes(p.category) ? "warning" : "info",
        text: `${prevMonth}에 있던 ${group} 항목이 이번 달엔 빠졌어요: ${p.name} ${won(p.amount)}`,
      });
    }
    for (const [k, c] of now) {
      if (c.amount <= 0 || (before.get(k)?.amount ?? 0) > 0) continue;
      explained += group === "지급" ? c.amount : -c.amount;
      reasons.push(c.name);
      notes.push({ level: "info", text: `${prevMonth}엔 없던 ${group} 항목이 생겼어요: ${c.name} ${won(c.amount)}` });
    }
  }

  // 실지급액: 크게 바뀌었는데 위의 항목 변동(상여·가불금 등)이나 입사 달 일할로 설명되면 '참고'로 낮춘다
  if (prev.netPay > 0) {
    const p = pct(cur.netPay, prev.netPay);
    if (Math.abs(p) >= NET_CHANGE_PCT) {
      const residual = Math.abs(cur.netPay - prev.netPay - explained) / prev.netPay * 100;
      const a = cur.workInfo?.workHours;
      const b = prev.workInfo?.workHours;
      const why =
        reasons.length > 0 && residual < NET_CHANGE_PCT
          ? ` ${reasons.join("·")} 변동 때문이에요.`
          : prevHired
            ? ` ${prevMonth}은 입사한 달이라 일할 계산됐던 것으로 보여요.`
            : a && b && a !== b
              ? ` 근로시간이 ${b}시간 → ${a}시간으로 바뀌었어요. 중간 퇴사·휴직이면 정상이에요.`
              : "";
      notes.push({
        level: (reasons.length > 0 && residual < NET_CHANGE_PCT) || prevHired ? "info" : "warning",
        text: `실지급액이 ${prevMonth} ${won(prev.netPay)} → 이번 달 ${won(cur.netPay)} (${pctText(p)})로 크게 ${p > 0 ? "늘었어요" : "줄었어요"}.${why}`,
      });
    }
  }

  // 확인 필요를 먼저
  return notes.sort((a, b) => (a.level === b.level ? 0 : a.level === "warning" ? -1 : 1));
}

/** 이번 달 배치를 지난달 배치와 비교한다 */
export function compareMonths(cur: PayrollBatch, prev: PayrollBatch): MonthDiff {
  const prevMonth = monthText(prev.payPeriod);
  const pairs = pairUp(cur.employees, prev.employees);
  const pairedPrev = new Set([...pairs.values()].map((p) => p.id));

  const employees: EmployeeDiff[] = [];
  for (const e of cur.employees) {
    const p = pairs.get(e.id);
    const notes: DiffNote[] = p
      ? compareEmployee(e, p, prev.payPeriod)
      : [
          {
            level: "info",
            text: `${prevMonth} 명세서에 없던 직원이에요${hiredIn(e, cur.payPeriod) ? ` (${hiredIn(e, cur.payPeriod)} 입사)` : ""}. 새로 입사했다면 4대보험 취득 신고를 했는지 확인하세요.`,
          },
        ];
    if (notes.length > 0) employees.push({ employeeId: e.id, name: e.name, notes });
  }

  const left = prev.employees.filter((p) => !pairedPrev.has(p.id)).map((p) => ({ name: p.name, netPay: p.netPay }));
  return { prevPeriod: prev.payPeriod, employees, left };
}

/** 같은 사업장인지 (자버 사업장코드가 있으면 코드로, 없으면 이름으로) */
export const sameCompany = (a: Pick<PayrollBatch, "companyCode" | "companyName">, b: Pick<PayrollBatch, "companyCode" | "companyName">) =>
  a.companyCode && b.companyCode ? a.companyCode === b.companyCode : a.companyName === b.companyName;

/**
 * 이번 달 배치의 지난달 배치를 찾는다. 같이 올린 파일에 지난달이 있으면 그것을, 없으면 월별 명세서 기록에서 찾는다.
 * 기록에는 오류 없는 직원만 들어 있다.
 */
export function findPrevBatch(cur: PayrollBatch, uploaded: PayrollBatch[], archived: PayrollBatch[]): PayrollBatch | undefined {
  const period = prevPeriodOf(cur.payPeriod);
  const match = (b: PayrollBatch) => b.payPeriod === period && sameCompany(b, cur);
  return uploaded.find(match) ?? archived.find(match);
}
