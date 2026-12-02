// 4대보험 신고 할 일: 월별 명세서 기록을 달마다 이어 보며 입사자(취득 신고)와 퇴사자(상실 신고)를 찾는다.
// 지난달과 다른 점(month-diff)과 같은 방식으로 직원을 짝짓는다.
// 신고 기한은 사유가 생긴 날이 속한 달의 다음 달 15일 (국민연금·건강보험·고용보험·산재보험 공통).
// 퇴사일은 급여대장에 없어서, 마지막으로 급여를 받은 달에 퇴사했다고 보고 기한을 잡는다.
// 화면 없이 계산만 하는 파일이다. 끝낸 표시는 insurance-done-store에 따로 둔다.
import type { EmployeePay, PayrollBatch } from "@/types/payroll";
import { pairUp, prevPeriodOf, sameCompany } from "./month-diff";

export type InsuranceKind = "취득" | "상실";

export type InsuranceTask = {
  /** 끝낸 표시를 기억하는 키: 사업장|종류|직원|귀속월 */
  id: string;
  kind: InsuranceKind;
  companyName: string;
  name: string;
  employmentType?: EmployeePay["employmentType"];
  /** 취득: 처음 나온 달, 상실: 마지막으로 나온 달 "2026-07" */
  period: string;
  /** 입사일 "2026-07-13" (취득일 때 알 수 있으면) */
  hireDate?: string;
  /** 신고 기한 "2026-08-15" */
  deadline: string;
  /** 왜 할 일이 됐는지 한 줄 */
  reason: string;
};

const monthText = (period: string) => `${Number(period.slice(5))}월`;

/** "2026-07" → "2026-08-15" (그 달의 다음 달 15일) */
function deadlineAfter(period: string): string {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 15));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-15`;
}

/** 입사일이 "YYYY-MM-DD"로 읽히면 그 달 "YYYY-MM" */
const hireMonth = (e: EmployeePay) => e.hireDate?.match(/^(\d{4}-\d{2})-\d{2}$/)?.[1];

/** 직원을 사업장 안에서 구분하는 키 (끝낸 표시가 다음에 열어도 이어지게) */
const personKey = (e: EmployeePay) =>
  e.match?.status === "matched" && e.match.memberId ? `m:${e.match.memberId}` : e.employeeNo ? `no:${e.employeeNo}` : `n:${e.name}|${e.birthDate ?? ""}`;

const companyKey = (b: PayrollBatch) => b.companyCode ?? b.companyName;

const dailyNote = (e: EmployeePay) => (e.employmentType === "일용" ? " 일용직은 근로내용확인신고로 대신해요." : "");

/**
 * 명세서 기록(사업장·귀속월별 배치)에서 4대보험 취득·상실 신고 할 일을 만든다.
 * - 취득: 지난달 기록이 있는데 없던 직원 / 지난달 기록이 없어도 입사일이 이번 달인 직원
 * - 상실: 지난달엔 있었는데 다음 달 기록에 없는 직원 (다음 달 기록이 있을 때만)
 */
export function insuranceTasks(batches: PayrollBatch[]): InsuranceTask[] {
  const tasks: InsuranceTask[] = [];
  const seen = new Set<string>();
  const push = (t: InsuranceTask) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    tasks.push(t);
  };

  for (const cur of batches) {
    const prevPeriod = prevPeriodOf(cur.payPeriod);
    const prev = batches.find((b) => b.payPeriod === prevPeriod && sameCompany(b, cur));
    const pairs = prev ? pairUp(cur.employees, prev.employees) : new Map<string, EmployeePay>();

    // 취득: 이번 달에 새로 나온 직원
    for (const e of cur.employees) {
      if (pairs.has(e.id)) continue;
      const hm = hireMonth(e);
      if (!prev && hm !== cur.payPeriod) continue; // 비교할 지난달이 없으면 입사일이 이번 달인 사람만
      // 입사일이 이번 달보다 앞이면 그 달 기준으로 기한을 잡는다 (늦게 올린 경우 기한이 이미 지났을 수 있다)
      const base = hm && hm <= cur.payPeriod ? hm : cur.payPeriod;
      const hireText = hm ? `${monthText(hm)} ${Number(e.hireDate!.slice(8))}일 입사` : "입사일 정보 없음";
      push({
        id: `${companyKey(cur)}|취득|${personKey(e)}|${cur.payPeriod}`,
        kind: "취득",
        companyName: cur.companyName,
        name: e.name,
        employmentType: e.employmentType,
        period: cur.payPeriod,
        hireDate: hm ? e.hireDate : undefined,
        deadline: deadlineAfter(base),
        reason: `${monthText(cur.payPeriod)} 명세서에 처음 나왔어요 (${hireText}).${dailyNote(e)}`,
      });
    }

    // 상실: 지난달에 있던 직원이 이번 달에 없음
    if (prev) {
      const stayed = new Set([...pairs.values()].map((p) => p.id));
      for (const p of prev.employees) {
        if (stayed.has(p.id)) continue;
        push({
          id: `${companyKey(cur)}|상실|${personKey(p)}|${prev.payPeriod}`,
          kind: "상실",
          companyName: cur.companyName,
          name: p.name,
          employmentType: p.employmentType,
          period: prev.payPeriod,
          deadline: deadlineAfter(prev.payPeriod),
          reason: `${monthText(prev.payPeriod)}까지 명세서에 있었고 ${monthText(cur.payPeriod)} 명세서엔 없어요. 퇴사가 맞다면 신고하고, 아니라면 급여대장에서 빠지지 않았는지 확인하세요.${dailyNote(p)}`,
        });
      }
    }
  }
  return tasks.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name, "ko"));
}

/** 오늘 기준 남은 날 (기한 당일 0, 지나면 음수). today는 "YYYY-MM-DD" */
export function daysLeft(deadline: string, today: string): number {
  return Math.round((Date.parse(deadline) - Date.parse(today)) / 86_400_000);
}
