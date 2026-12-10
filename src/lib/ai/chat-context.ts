// 챗봇에게 넘길 '내 사업장 숫자' 요약. 브라우저(chat-widget)에서 만들어 api/chat에 보낸다.
// Gemini 무료 등급은 보낸 내용이 Google 서비스 개선에 쓰일 수 있어서 직원·사업장 이름은 보내지 않는다.
// 이름 대신 '직원A', '사업장A' 같은 별칭을 보내고, 답이 오면 화면에서 별칭을 실제 이름으로 되돌린다.
import type { ArchivedPayslips } from "@/lib/archive-store";
import type { Owner } from "@/lib/hr-store";
import { compareCategories, compareEmployees, summarizeMonths, type MonthStat } from "@/lib/monthly-stats";

/** 요약에 넣는 최근 달 수 */
const MONTHS = 6;
/** 항목·직원 변동은 큰 것부터 이만큼만 */
const TOP = 10;

export type ChatContext = {
  /** Gemini에게 보내는 요약 글 (이름 없음) */
  text: string;
  /** 별칭 → 실제 이름. 브라우저에만 둔다 */
  names: Record<string, string>;
};

/** 로그인한 사업주의 사업장 기록만 고른다 (사업장코드가 없는 기록은 이름이 같을 때만). 대시보드와 같은 기준 */
export function ownedArchive(all: ArchivedPayslips[], owner: Owner): ArchivedPayslips[] {
  return all.filter((a) =>
    owner.workplaces.some((w) => w.code === a.batch.companyCode || (!a.batch.companyCode && w.name === a.batch.companyName)),
  );
}

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : "±"}${won(Math.abs(n))}`;
const pct = (p: number | null) => (p === null ? "" : ` (${p > 0 ? "+" : ""}${p.toFixed(1)}%)`);
const monthText = (period: string) => {
  const [y, m] = period.split("-");
  return `${y}년 ${Number(m)}월`;
};

/** 0→A, 25→Z, 26→AA … ('직원3명'처럼 숫자와 헷갈리지 않게 알파벳을 쓴다) */
const letters = (n: number): string => (n < 26 ? "" : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

export function buildChatContext(archive: ArchivedPayslips[]): ChatContext | null {
  const stats = summarizeMonths(archive).slice(-MONTHS);
  if (stats.length === 0) return null;

  const names: Record<string, string> = {};
  const aliasOf = new Map<string, string>();
  const alias = (prefix: "직원" | "사업장", real: string) => {
    const id = `${prefix}:${real}`;
    let a = aliasOf.get(id);
    if (!a) {
      a = `${prefix}${letters([...aliasOf.keys()].filter((k) => k.startsWith(`${prefix}:`)).length)}`;
      aliasOf.set(id, a);
      names[a] = real;
    }
    return a;
  };

  const lines: string[] = [];
  lines.push(`기록이 있는 달: ${stats.map((s) => monthText(s.period)).join(", ")}`);
  lines.push("");
  lines.push("## 달별 합계 (오래된 달부터)");
  for (const s of stats) {
    lines.push(
      `- ${monthText(s.period)}: 인원 ${s.headcount}명, 지급 합계 ${won(s.totalEarnings)}, 공제 합계 ${won(s.totalDeductions)}, 실지급 합계 ${won(s.netPay)}, 1인 평균 실지급 ${won(s.avgNet)}`,
    );
  }

  const cur = stats[stats.length - 1];
  const prev: MonthStat | undefined = stats[stats.length - 2];

  lines.push("");
  lines.push(`## ${monthText(cur.period)} 항목별 합계`);
  lines.push(`- 지급: ${Object.entries(cur.earnings).map(([k, v]) => `${k} ${won(v)}`).join(", ") || "없음"}`);
  lines.push(`- 공제: ${Object.entries(cur.deductions).map(([k, v]) => `${k} ${won(v)}`).join(", ") || "없음"}`);

  const companies = Object.entries(cur.byCompany);
  if (companies.length > 1) {
    lines.push(`- 사업장별: ${companies.map(([c, v]) => `${alias("사업장", c)} ${v.headcount}명 실지급 ${won(v.netPay)}`).join(", ")}`);
  }

  // 직원 키는 "이름@사업장" (동명이인은 "이름#사번@사업장")
  const multi = companies.length > 1 || (prev !== undefined && Object.keys(prev.byCompany).length > 1);
  const who = (key: string) => {
    const at = key.lastIndexOf("@");
    const name = key.slice(0, at).replace(/#.*$/, "");
    const company = key.slice(at + 1);
    return `${alias("직원", name)}${multi ? `(${alias("사업장", company)})` : ""}`;
  };
  const people = Object.entries(cur.byEmployee).sort((a, b) => b[1] - a[1]);
  lines.push(
    `- 직원별 실지급(많은 순${people.length > TOP * 2 ? `, 상위 ${TOP * 2}명` : ""}): ${people.slice(0, TOP * 2).map(([k, v]) => `${who(k)} ${won(v)}`).join(", ")}`,
  );

  if (prev) {
    const changed = (rows: ReturnType<typeof compareCategories>) =>
      rows
        .filter((r) => r.diff !== 0)
        .slice(0, TOP)
        .map((r) => `${r.category} ${signed(r.diff)}${pct(r.pct)}`)
        .join(", ") || "변동 없음";
    lines.push("");
    lines.push(`## ${monthText(prev.period)} → ${monthText(cur.period)} 변화`);
    lines.push(
      `- 인원 ${prev.headcount}명 → ${cur.headcount}명, 지급 합계 ${signed(cur.totalEarnings - prev.totalEarnings)}, 공제 합계 ${signed(cur.totalDeductions - prev.totalDeductions)}, 실지급 합계 ${signed(cur.netPay - prev.netPay)}`,
    );
    lines.push(`- 지급 항목 변동(큰 순): ${changed(compareCategories(cur.earnings, prev.earnings))}`);
    lines.push(`- 공제 항목 변동(큰 순): ${changed(compareCategories(cur.deductions, prev.deductions))}`);

    const changes = compareEmployees(cur, prev);
    const joined = changes.filter((p) => p.kind === "new");
    const left = changes.filter((p) => p.kind === "left");
    const moved = changes.filter((p) => p.kind === "changed").slice(0, TOP);
    lines.push(`- 새로 들어온 직원: ${joined.map((p) => `${who(p.key)} 실지급 ${won(p.cur)}`).join(", ") || "없음"}`);
    lines.push(`- 빠진 직원: ${left.map((p) => `${who(p.key)} 지난달 실지급 ${won(p.prev)}`).join(", ") || "없음"}`);
    lines.push(`- 실지급액이 바뀐 직원(큰 순): ${moved.map((p) => `${who(p.key)} ${won(p.prev)} → ${won(p.cur)} (${signed(p.diff)})`).join(", ") || "없음"}`);
  } else {
    lines.push("");
    lines.push("지난달 기록이 없어서 전월 비교는 할 수 없다.");
  }

  return { text: lines.join("\n"), names };
}

/** 한글 끝 글자에 받침이 있으면 true, 받침이 ㄹ이면 "ㄹ", 한글이 아니면 null */
function finalConsonant(word: string): boolean | "ㄹ" | null {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return null;
  const jong = code % 28;
  return jong === 0 ? false : jong === 8 ? "ㄹ" : true;
}

/** [받침 있을 때, 없을 때]. 긴 것부터 맞춘다 */
const PARTICLES: [string, string][] = [
  ["이에요", "예요"],
  ["이랑", "랑"],
  ["으로", "로"],
  ["은", "는"],
  ["이", "가"],
  ["을", "를"],
  ["과", "와"],
];
const PARTICLE_RE = PARTICLES.flat()
  .sort((a, b) => b.length - a.length)
  .join("|");

/** 이름 뒤 조사를 받침에 맞춘다. AI는 별칭(직원A)에 맞춰 조사를 붙여서 실제 이름과 안 맞을 수 있다 */
function fixParticle(name: string, particle: string): string {
  const pair = PARTICLES.find((p) => p.includes(particle));
  const fc = finalConsonant(name);
  if (!pair || fc === null) return particle;
  if (pair[0] === "으로") return fc === true ? "으로" : "로"; // ㄹ 받침은 '로'
  return fc ? pair[0] : pair[1];
}

/** 답에 나온 별칭(직원A, 사업장B…)을 실제 이름으로 되돌리고, 바로 뒤 조사도 이름에 맞춘다. 모르는 별칭은 그대로 둔다 */
export function restoreNames(text: string, names: Record<string, string>): string {
  // 조사는 뒤에 한글이 더 붙지 않을 때만 조사로 본다 ('직원A이번'의 '이'는 조사가 아니다)
  const re = new RegExp(`(?:직원|사업장)[A-Z]+(?:(${PARTICLE_RE})(?![가-힣]))?`, "g");
  return text.replace(re, (m: string, particle?: string) => {
    const alias = particle ? m.slice(0, -particle.length) : m;
    const name = names[alias];
    if (!name) return m;
    return particle ? name + fixParticle(name, particle) : name;
  });
}
