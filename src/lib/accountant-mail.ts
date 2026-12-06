// 확인·수정 화면에서 오류가 났을 때, 세무사·노무사에게 보낼 문의 메일 내용을 만든다.
// 메일 본문에는 직원 이름·항목·금액만 넣는다. 주민번호·생년월일·연락처·계좌 같은 개인정보는 넣지 않는다.
import type { EmployeePay, Issue, PayrollBatch } from "@/types/payroll";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const sum = (xs: { amount: number }[]) => xs.reduce((a, b) => a + b.amount, 0);

/** 비과세 한도 초과 경고. 자녀 수에 따라 정상일 수 있는 보육수당은 info라서 들어가지 않는다 */
export const isTaxFreeWarning = (i: Issue) => i.code === "TAX_FREE_LIMIT" && i.level === "warning";

/** 문의에 넣을 안내: 오류, 숫자 확인 필요, 비과세 한도 초과(경고). 참고(info)는 뺀다 */
export const NUMBER_CODES: Issue["code"][] = ["SUM_MISMATCH", "NET_MISMATCH", "RATE_OUT_OF_RANGE"];
export const isInquiryIssue = (i: Issue) => i.level === "error" || (i.level === "warning" && NUMBER_CODES.includes(i.code)) || isTaxFreeWarning(i);

export function inquiryEmployees(b: PayrollBatch): { e: EmployeePay; issues: Issue[] }[] {
  return b.employees
    .map((e) => ({ e, issues: e.issues.filter(isInquiryIssue) }))
    .filter((x) => x.issues.length > 0);
}

/** 오류가 난 칸의 이름과 금액 ("earnings.2" → "기본급 1,500,000원") */
function fieldText(e: EmployeePay, field?: string): string | null {
  if (!field) return null;
  const totals = { totalEarnings: "지급합계", totalDeductions: "공제합계", netPay: "실지급액" } as const;
  if (field in totals) {
    const k = field as keyof typeof totals;
    return `${totals[k]} ${won(e[k])}`;
  }
  const m = field.match(/^(earnings|deductions)\.(\d+)$/);
  const it = m && e[m[1] as "earnings" | "deductions"][Number(m[2])];
  return it ? `${it.label} ${won(it.amount)}` : null;
}

/** 화면용 안내 문구(~요)를 메일용 비즈니스 말투(~입니다)로 바꾼다 */
export function formal(msg: string): string {
  return msg
    .replace(/작성한 사무소에 확인해 주세요/g, "확인 부탁드립니다")
    .replace(/원인데 /g, "원이나 ")
    .replace(/근처라서/g, "수준이므로")
    .replace(/확인해 주세요/g, "확인 부탁드립니다")
    .replace(/입력해 주세요/g, "입력이 필요합니다")
    .replace(/(이에요|예요)/g, "입니다")
    .replace(/달라요/g, "다릅니다")
    .replace(/않아요/g, "않습니다")
    .replace(/있어요/g, "있습니다")
    .replace(/없어요/g, "없습니다")
    .replace(/넘어요/g, "넘습니다")
    .replace(/보여요/g, "보입니다")
    .replace(/했어요/g, "했습니다")
    .replace(/([았었])어요/g, "$1습니다");
}

export function buildInquiry(b: PayrollBatch, writerLabel: string, ownerName?: string, extras: string[] = []): { subject: string; body: string } {
  const [y, mo] = b.payPeriod.split("-");
  const month = mo ? `${y}년 ${Number(mo)}월` : b.payPeriod;
  const rows = inquiryEmployees(b);
  // 비과세만 있으면 '틀렸다'가 아니라 처리 확인을 부탁한다
  const taxCount = rows.filter((r) => r.issues.some(isTaxFreeWarning)).length;
  const numberCount = rows.filter((r) => r.issues.some((i) => !isTaxFreeWarning(i))).length;
  const topic = rows.length === 0 ? "확인이 필요한 부분" : numberCount === 0 ? "비과세 한도를 넘는 항목" : taxCount === 0 ? "금액이 맞지 않는 부분" : "금액이 맞지 않는 부분과 비과세 한도를 넘는 항목";
  const lines: string[] = [
    `안녕하십니까, ${writerLabel}님.`,
    `${b.companyName}입니다. ${month} 급여대장(${b.sourceFile})으로 급여명세서를 작성하던 중 ${topic}이 있어 문의드립니다.`,
    rows.length === 0
      ? "아래 내용을 확인해 주시고, 회신 부탁드립니다."
      : numberCount === 0
      ? "아래 직원의 초과 금액이 과세로 처리되었는지 확인해 주시면 감사하겠습니다."
      : "아래 직원의 내역이 맞는지 확인해 주시고, 수정이 필요한 경우 회신 부탁드립니다.",
    "",
  ];
  rows.forEach(({ e, issues }, n) => {
    lines.push(`${n + 1}. ${e.name}`);
    for (const i of issues) {
      const where = fieldText(e, i.field);
      lines.push(`  - ${formal(i.message)}${where ? ` (해당 칸: ${where})` : ""}`);
    }
    // 합계 비교는 숫자가 안 맞는 직원에게만 붙인다
    if (issues.every(isTaxFreeWarning)) {
      lines.push("");
      return;
    }
    lines.push(
      `  · 급여대장에 적힌 값: 지급합계 ${won(e.totalEarnings)} / 공제합계 ${won(e.totalDeductions)} / 실지급액 ${won(e.netPay)}`,
      `  · 항목을 직접 더한 값: 지급 ${won(sum(e.earnings))} / 공제 ${won(sum(e.deductions))} / 실지급 ${won(sum(e.earnings) - sum(e.deductions))}`,
      "",
    );
  });
  if (extras.length > 0) {
    lines.push(rows.length > 0 ? "[그 밖에 확인 요청]" : "[확인 요청]");
    extras.forEach((t) => lines.push(`  - ${t}`));
    lines.push("");
  }
  lines.push("바쁘시겠지만 검토 후 회신 주시면 감사하겠습니다.", ownerName ? `${b.companyName} ${ownerName} 드림` : `${b.companyName} 드림`);
  return { subject: `[${b.companyName}] ${month} 급여대장 확인 요청 (${rows.length > 0 ? `${rows.length}명` : `${extras.length}건`})`, body: lines.join("\n") };
}

/** 메일 앱을 여는 링크. 한글이 들어가서 인코딩이 필요하다 */
export function mailtoLink(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body).replace(/%0A/g, "%0D%0A")}`;
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** 문자 앱을 여는 링크 (휴대폰에서 열린다) */
export function smsLink(phone: string, body: string): string {
  return `sms:${phone.replace(/[^\d+]/g, "")}?body=${encodeURIComponent(body)}`;
}
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const isPhone = (s: string) => s.replace(/\D/g, "").length >= 8;


/** 숫자가 안 맞아서 급여대장을 만든 곳에 물어봐야 하는 직원 (참고 수준인 info는 뺀다). 이게 없으면 확인·수정을 건너뛰고 바로 명세서로 간다 */
export function numberProblems(b: PayrollBatch): { e: EmployeePay; issues: Issue[] }[] {
  return b.employees
    .map((e) => ({ e, issues: e.issues.filter((i) => NUMBER_CODES.includes(i.code) && i.level !== "info") }))
    .filter((x) => x.issues.length > 0);
}

/** 화면용 한 줄 설명: "지급합계가 1만 원 안 맞아요" (자세한 문장은 문의 내용에 들어 있다) */
export function briefIssue(e: EmployeePay, i: Issue): string {
  const gap = (n: number) => (Math.abs(n) >= 10000 && Math.abs(n) % 10000 === 0 ? `${Math.abs(n) / 10000}만 원` : won(Math.abs(n)));
  if (i.code === "SUM_MISMATCH" && i.field === "totalDeductions") return `공제합계가 ${gap(e.totalDeductions - sum(e.deductions))} 안 맞아요`;
  if (i.code === "SUM_MISMATCH") return `지급합계가 ${gap(e.totalEarnings - sum(e.earnings))} 안 맞아요`;
  if (i.code === "NET_MISMATCH") return `실지급액이 ${gap(e.netPay - (e.totalEarnings - e.totalDeductions))} 안 맞아요`;
  if (i.code === "RATE_OUT_OF_RANGE") {
    const m = i.field?.match(/^(earnings|deductions)\.(\d+)$/);
    const item = m && e[m[1] as "earnings" | "deductions"][Number(m[2])];
    return `${item ? item.label : "금액"}이 평소와 달라요`;
  }
  return i.message.split(/(?<=[.요])\s/)[0];
}
