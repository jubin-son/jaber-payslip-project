"use client";
// 직원 한 명의 급여명세서 한 장. 목록 미리보기(/payslips)와 직원용 링크(/p/[id])가 같이 쓴다.
// 휴대폰·컴퓨터 모두에서 보이고, 인쇄·PDF로 저장할 때는 테두리와 그림자를 없앤다.
import type { EmployeePay, PayItem, PayrollBatch } from "@/types/payroll";
import { headcountOf, incomeTypeOfEmployee, rosterStore, settingsStore, type HrSettings } from "@/lib/hr-store";
import type { JaberEmployee } from "@/lib/jaber-db";
import { calcMethodOf, overtimeRuleText, resolveHeadcount, type StatementContext } from "@/lib/wage-statement";
import { dateIn, htmlLang, itemText, MESSAGES, methodIn, moneyText, titleIn, type Lang } from "@/lib/payslip-i18n";

/**
 * 명세서 기재 기준: 상시근로자 수(기본 관리)는 사업장 단위, 소득 구분(임직원 관리)은 직원 단위로 정한다.
 * forEmployee(e)로 직원 한 명의 기준을 얻는다.
 */
export type BatchStatementContext = {
  headcount: StatementContext["headcount"];
  estimated: boolean;
  count: number;
  forEmployee: (e: EmployeePay) => StatementContext;
};

export function useStatementContext(batch: PayrollBatch): BatchStatementContext {
  return statementContextOf(settingsStore.use(), rosterStore.use(), batch);
}

export function statementContextOf(settings: HrSettings | null, roster: JaberEmployee[] | null, batch: PayrollBatch): BatchStatementContext {
  const isBiz = (e: EmployeePay) => incomeTypeOfEmployee(roster, e) === "사업소득";
  const hc = resolveHeadcount(headcountOf(settings, batch.companyCode), batch, isBiz);
  const forEmployee = (e: EmployeePay): StatementContext => {
    const businessIncome = isBiz(e);
    const id = e.match?.memberId;
    // 명부에 근로소득으로 적혀 있는데 급여대장 때문에 사업소득이 된 경우 (명세서 기재 확인에 알린다)
    const overridesRoster = businessIncome && !!id && roster?.find((r) => r.memberId === id)?.incomeType === "근로소득";
    return { headcount: hc.value, businessIncome, overridesRoster };
  };
  return { headcount: hc.value, estimated: hc.estimated, count: hc.count, forEmployee };
}

function Rows({
  title,
  items,
  total,
  totalLabel,
  methodOf,
  lang,
}: {
  title: string;
  items: PayItem[];
  total: number;
  totalLabel: string;
  /** 항목별 계산방법 (출근일수·시간에 따라 달라지는 항목만) */
  methodOf?: (it: PayItem) => string | undefined;
  lang: Lang;
}) {
  const t = MESSAGES[lang];
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="flex flex-col divide-y rounded-lg border">
        {items.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{t.noItems}</li>}
        {items.map((it, i) => {
          const text = itemText(it, lang);
          const method = methodOf?.(it);
          return (
            <li key={`${it.label}-${i}`} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
              <span className="flex min-w-0 flex-col">
                <span className="flex flex-wrap items-center gap-1.5">
                  {text.name}
                  {text.original && <span lang="ko" className="text-xs text-muted-foreground">{text.original}</span>}
                  {it.taxFree && <span className="rounded bg-muted px-1.5 text-[11px] leading-4 text-muted-foreground">{t.taxFree}</span>}
                </span>
                {text.desc && <span className="text-xs text-muted-foreground">{text.desc}</span>}
                {method && <span className="text-xs text-muted-foreground">{methodIn(method, lang)}</span>}
              </span>
              <span className="shrink-0 text-right tabular-nums">{moneyText(it.amount, lang)}</span>
            </li>
          );
        })}
        <li className="flex items-baseline justify-between gap-3 bg-muted/50 px-3 py-2 text-sm font-medium">
          <span>{totalLabel}</span>
          <span className="shrink-0 text-right tabular-nums">{moneyText(total, lang)}</span>
        </li>
      </ul>
    </section>
  );
}

export function PayslipCard({
  batch,
  employee: e,
  context,
  lang = "ko",
}: {
  batch: PayrollBatch;
  employee: EmployeePay;
  /** 다른 기기에서 여는 명세서는 보낼 때 정해 둔 기준을 쓴다 (그 기기에는 기본 관리·임직원 정보가 없으므로) */
  context?: StatementContext;
  /** 직원이 링크 화면에서 고른 언어. 담당자 화면은 한국어만 쓴다 */
  lang?: Lang;
}) {
  const t = MESSAGES[lang];
  const w = e.workInfo;
  const work = [
    w?.workDays ? t.workDays(w.workDays) : null,
    w?.workHours ? t.workHours(w.workHours) : null,
    w?.overtimeHours ? t.overtimeHours(w.overtimeHours) : null,
    w?.hourlyWage ? t.hourlyWage(moneyText(w.hourlyWage, lang)) : null,
  ].filter(Boolean);

  // 같은 이름 구분용 (사번·생년월일·입사일)
  const idInfo = [
    e.employeeNo ? `${t.employeeNo} ${e.employeeNo}` : "",
    e.birthDate ? `${t.birthDate} ${e.birthDate}` : "",
    e.hireDate ? `${t.hireDate} ${e.hireDate}` : "",
  ].filter(Boolean);
  // 임직원 관리에서 사업소득으로 정한 직원은 제목을 바꾼다
  const localCtx = useStatementContext(batch).forEmployee(e);
  const ctx = context ?? localCtx;
  const docTitle = ctx.businessIncome ? t.businessPayslip : t.payslip;
  // 문구는 하나뿐이라 있는지만 보고 번역표의 글을 쓴다
  const rule = lang === "ko" ? overtimeRuleText(e, ctx) : overtimeRuleText(e, ctx) && t.overtimeRule;

  return (
    <article lang={htmlLang(lang)} className="@container mx-auto flex w-full max-w-2xl flex-col gap-5 break-inside-avoid rounded-2xl border bg-background p-5 shadow-sm print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{batch.companyName}</p>
        <h2 className="text-xl font-semibold">{titleIn(batch.payPeriod, docTitle, lang)}</h2>
        <p className="text-sm text-muted-foreground">{t.payDate} {dateIn(batch.payDate, lang)}</p>
      </header>

      <div className="flex flex-col gap-0.5 border-t pt-4">
        <p className="text-sm">
          <span className="font-medium">{e.name}</span>
          {[e.department, e.position].filter(Boolean).length > 0 && (
            <span className="text-muted-foreground"> · {[e.department, e.position].filter(Boolean).join(" ")}</span>
          )}
        </p>
        {idInfo.length > 0 && <p className="text-xs text-muted-foreground">{idInfo.join(" · ")}</p>}
        {work.length > 0 && <p className="text-xs text-muted-foreground">{work.join(" · ")}</p>}
      </div>

      <div className="flex flex-col gap-1 rounded-xl bg-muted px-4 py-3">
        <span className="text-xs text-muted-foreground">{t.netPay}</span>
        <span className="text-2xl font-semibold tabular-nums">{moneyText(e.netPay, lang)}</span>
      </div>

      {/* 명세서 칸이 넓으면 지급 왼쪽·공제 오른쪽, 좁으면(휴대폰·나란히 보기) 지급 아래에 공제. 화면이 아니라 칸 너비로 정한다 */}
      <div className="grid grid-cols-1 items-start gap-4 @sm:grid-cols-2 @sm:gap-5 print:grid-cols-2">
        <Rows lang={lang} title={t.earnings} items={e.earnings} total={e.totalEarnings} totalLabel={t.totalEarnings} methodOf={(it) => calcMethodOf(it, e, ctx)} />
        <Rows lang={lang} title={t.deductions} items={e.deductions} total={e.totalDeductions} totalLabel={t.totalDeductions} />
      </div>

      {rule && <p className="text-xs text-muted-foreground">{rule}</p>}
      <p className="text-xs text-muted-foreground">{t.askManager}</p>
    </article>
  );
}
