"use client";
// 지난달 명세서와 나란히 보기: 달라진 항목을 먼저 요약하고, 두 달 명세서를 함께 보여 준다.
// 넓은 화면은 왼쪽 지난달·오른쪽 이번 달, 좁은 화면은 이번 달을 위에 둔다.
import { PayslipCard } from "@/app/payslips/payslip-card";
import { periodText, won } from "@/app/payslips/use-reviewed";
import { compareCategories, signedWon, type CategoryTotals } from "@/lib/monthly-stats";
import type { EmployeePay, PayItem, PayrollBatch } from "@/types/payroll";

/** 항목별 합계. '기타'는 원본 이름으로 나눠야 서로 다른 항목이 섞이지 않는다 */
function totalsOf(items: PayItem[]): CategoryTotals {
  const t: CategoryTotals = {};
  for (const it of items) {
    const k = it.category === "기타지급" || it.category === "기타공제" ? it.label : it.category;
    t[k] = (t[k] ?? 0) + it.amount;
  }
  return t;
}

/** 지급·공제는 늘어난 게 빨강, 줄어든 게 파랑 (대시보드와 같게) */
const tone = (diff: number) => (diff > 0 ? "text-rose-600" : diff < 0 ? "text-blue-600" : "text-muted-foreground");

export function CompareView({
  cur,
  employee,
  prev,
  prevEmployee,
}: {
  cur: PayrollBatch;
  employee: EmployeePay;
  prev: PayrollBatch;
  prevEmployee: EmployeePay;
}) {
  const changed = (group: "earnings" | "deductions", title: string) =>
    compareCategories(totalsOf(employee[group]), totalsOf(prevEmployee[group]))
      .filter((r) => r.diff !== 0)
      .map((r) => ({ ...r, title }));
  const rows = [...changed("earnings", "지급"), ...changed("deductions", "공제")];
  const net = employee.netPay - prevEmployee.netPay;

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2 rounded-xl border bg-white p-4 text-sm">
        <p className="font-semibold">
          {periodText(prev.payPeriod)}보다 실지급액 <span className={tone(net)}>{signedWon(net)}</span>
          <span className="font-normal text-muted-foreground">
            {" "}
            ({won(prevEmployee.netPay)} → {won(employee.netPay)})
          </span>
        </p>
        {rows.length === 0 ? (
          <p className="text-muted-foreground">지급·공제 항목은 지난달과 같아요.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {rows.map((r) => (
              <li key={`${r.title}-${r.category}`} className="flex justify-between gap-3 py-1.5">
                <span>
                  <span className="mr-1.5 text-xs text-muted-foreground">{r.title}</span>
                  {r.category}
                </span>
                <span className={`shrink-0 tabular-nums ${tone(r.diff)}`}>{signedWon(r.diff)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="order-2 flex min-w-0 flex-col gap-2 xl:order-1">
          <p className="text-sm font-semibold text-muted-foreground">지난달 · {periodText(prev.payPeriod)}</p>
          <PayslipCard batch={prev} employee={prevEmployee} />
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-2 xl:order-2">
          <p className="text-sm font-semibold">이번 달 · {periodText(cur.payPeriod)}</p>
          <PayslipCard batch={cur} employee={employee} />
        </div>
      </div>
    </div>
  );
}
