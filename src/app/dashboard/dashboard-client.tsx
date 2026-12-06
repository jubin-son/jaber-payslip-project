"use client";
// 월별 급여 대시보드: 쌓인 명세서 기록을 달마다 합산해 추이와 전월 대비 변동을 보여 준다.
// 데이터는 archive-store(localStorage)에서 읽고, 계산은 monthly-stats에서 한다.
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { periodText, won } from "@/app/payslips/use-reviewed";
import { useArchive } from "@/lib/archive-store";
import { useOwner } from "@/lib/hr-store";
import {
  companiesOf,
  compareCategories,
  compareEmployees,
  employeeHistories,
  type EmployeeHistory,
  pctText,
  signedWon,
  summarizeMonths,
  type MonthStat,
} from "@/lib/monthly-stats";

/** 지급·공제는 늘어난 게 빨강, 줄어든 게 파랑 (비용 관점) */
const tone = (diff: number) => (diff > 0 ? "text-rose-600" : diff < 0 ? "text-blue-600" : "text-muted-foreground");

export function DashboardClient() {
  const all = useArchive();
  const owner = useOwner();
  // 로그인한 사업주의 사업장 기록만 본다 (사업장코드가 없는 기록은 이름이 같을 때만)
  const archive =
    all && owner
      ? all.filter((a) => owner.workplaces.some((w) => w.code === a.batch.companyCode || (!a.batch.companyCode && w.name === a.batch.companyName)))
      : null;
  const [company, setCompany] = useState("");
  const [month, setMonth] = useState<string | null>(null);
  const [tab, setTab] = useState<"all" | "employee">("all");
  const [empKey, setEmpKey] = useState<string | null>(null);

  if (archive === null) return <p className="text-muted-foreground">불러오는 중…</p>;
  if (archive.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{owner?.company.name ?? "내 사업장"}의 쌓인 명세서가 아직 없어요</CardTitle>
          <CardDescription>급여대장을 올려 명세서로 변환하면 달마다 여기에 모여요.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/upload">급여명세서 작성하러 가기</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const companies = companiesOf(archive);
  const sel = companies.includes(company) ? company : "";
  const stats = summarizeMonths(archive, sel || undefined);
  const curIdx = Math.max(0, month ? stats.findIndex((s) => s.period === month) : stats.length - 1);
  const cur = stats[curIdx];
  const prev = curIdx > 0 ? stats[curIdx - 1] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-1 rounded-xl bg-neutral-100 p-1 text-sm font-semibold sm:w-fit" role="tablist">
        {([["all", "이번 달 요약"], ["employee", "직원별 월급 변화"]] as const).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-4 py-1.5 ${tab === k ? "bg-white shadow-sm" : "text-neutral-500 hover:text-neutral-900"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* 보기 조건 */}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">사업장</span>
          <select value={sel} onChange={(e) => setCompany(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
            <option value="">전체</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        {tab === "all" && (
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">기준월</span>
          <select value={cur.period} onChange={(e) => setMonth(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
            {stats.map((s) => (
              <option key={s.period} value={s.period}>
                {periodText(s.period)}
              </option>
            ))}
          </select>
        </label>
        )}
        {tab === "all" && <span className="text-muted-foreground">{prev ? `${periodText(prev.period)}과 비교` : "비교할 이전 달이 아직 없어요"}</span>}
      </div>

      {tab === "employee" ? (
        <EmployeeView histories={employeeHistories(archive, sel || undefined)} empKey={empKey} onPick={setEmpKey} />
      ) : (
      <>
      {/* 이번 달에 달라진 점을 맨 위에 보여 준다. 비교할 지난달이 없으면 한눈에 보기 아래에 안내만 둔다 */}
      {prev && <Highlights cur={cur} prev={prev} />}
      <Summary cur={cur} prev={prev} />
      {!prev && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">다음 달 명세서를 변환하면 지난달과 비교한 변동이 여기에 나와요.</CardContent></Card>}
      <Trend stats={stats} curPeriod={cur.period} />
      {(prev || (!sel && Object.keys(cur.byCompany).length > 1)) && (
        <details className="group rounded-xl border bg-white">
          <summary className="cursor-pointer select-none px-5 py-4 text-sm font-semibold text-neutral-600 hover:text-neutral-900">
            자세한 표 보기 (항목별·직원별·사업장별)
          </summary>
          <div className="flex flex-col gap-6 border-t bg-neutral-50 p-4">
            {prev && <Compare cur={cur} prev={prev} />}
            {!sel && Object.keys(cur.byCompany).length > 1 && <Companies cur={cur} prev={prev} />}
          </div>
        </details>
      )}
      </>
      )}

      <p className="text-xs text-muted-foreground">
        명세서 변환 화면에서 오류 없는 직원만 저장돼요. 기록은 이 브라우저에 있어서, 다른 기기에서 보려면 저장소(Supabase) 연결이 필요해요.
      </p>
    </div>
  );
}

/** 큰 금액은 "1,070만 원"처럼 읽기 쉽게 */
const man = (n: number) => {
  const v = Math.abs(Math.round(n));
  if (v < 10000) return `${v.toLocaleString("ko-KR")}원`;
  let m = Math.floor(v / 10000);
  let c = Math.round((v % 10000) / 1000); // 천원 단위로 반올림
  if (c === 10) {
    m += 1;
    c = 0;
  }
  return `${m.toLocaleString("ko-KR")}만${c ? ` ${c}천` : ""} 원`;
};
/** "지난달보다 242만 원 늘었어요" / "지난달과 같아요". base는 비교 대상 이름 (기본: 지난달) */
const moreLess = (diff: number, base = "지난달") =>
  diff > 0 ? `${base}보다 ${man(diff)} 늘었어요` : diff < 0 ? `${base}보다 ${man(diff)} 줄었어요` : `${base}과 같아요`;

/** 맨 위 한눈에 보기: 한 문장 + 큰 숫자 3개 */
function Summary({ cur, prev }: { cur: MonthStat; prev?: MonthStat }) {
  const items = [
    { label: "이번 달 직원", value: `${cur.headcount}명`, note: prev ? (cur.headcount === prev.headcount ? "지난달과 같아요" : `지난달보다 ${Math.abs(cur.headcount - prev.headcount)}명 ${cur.headcount > prev.headcount ? "늘었어요" : "줄었어요"}`) : "" },
    { label: "총 급여 (세금·보험 떼기 전)", value: won(cur.totalEarnings), note: prev ? moreLess(cur.totalEarnings - prev.totalEarnings) : "" },
    { label: "직원이 실제로 받는 돈", value: won(cur.netPay), note: prev ? moreLess(cur.netPay - prev.netPay) : "" },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl leading-snug sm:text-2xl">
          {periodText(cur.period)}에는 직원 {cur.headcount}명에게 {man(cur.netPay)}을 지급해요.
        </CardTitle>
        <CardDescription className="text-base">
          {prev ? `${moreLess(cur.netPay - prev.netPay, periodText(prev.period))}.` : "지난달 기록이 쌓이면 비교해서 보여드려요."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-3 sm:gap-4">
        {items.map((it) => (
          <div key={it.label} className="rounded-xl bg-neutral-50 px-4 py-3 sm:p-4">
            <p className="text-sm text-muted-foreground">{it.label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">{it.value}</p>
            {it.note && <p className="mt-1 text-sm text-neutral-600">{it.note}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** 지난달과 달라진 점을 문장으로 (확인할 것만 짧게) */
function Highlights({ cur, prev }: { cur: MonthStat; prev: MonthStat }) {
  const people = compareEmployees(cur, prev);
  const news = people.filter((p) => p.kind === "new");
  const left = people.filter((p) => p.kind === "left");
  const changed = people.filter((p) => p.kind === "changed");
  const top = compareCategories(cur.earnings, prev.earnings).find((r) => r.diff !== 0);
  const names = (l: typeof people) => l.slice(0, 3).map((p) => p.name).join(", ") + (l.length > 3 ? ` 외 ${l.length - 3}명` : "");
  const lines: { icon: string; text: string }[] = [];
  if (news.length) lines.push({ icon: "🟢", text: `새로 들어온 직원 ${news.length}명 (${names(news)})` });
  if (left.length) lines.push({ icon: "⚪", text: `지난달엔 있었는데 이번 달엔 없는 직원 ${left.length}명 (${names(left)})` });
  if (changed.length)
    lines.push({
      icon: "🟡",
      text: `월급이 달라진 직원 ${changed.length}명 — ${changed.slice(0, 3).map((p) => `${p.name} ${p.diff > 0 ? "+" : "-"}${man(p.diff)}`).join(", ")}${changed.length > 3 ? " 외" : ""}`,
    });
  if (top) lines.push({ icon: "📊", text: `지급 항목 중 '${top.category}'이(가) 가장 크게 ${top.diff > 0 ? "늘었어요" : "줄었어요"} (${top.diff > 0 ? "+" : "-"}${man(top.diff)})` });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{periodText(prev.period)}과 달라진 점</CardTitle>
      </CardHeader>
      <CardContent>
        {lines.length === 0 ? (
          <p className="text-base">✅ 달라진 점이 없어요. 직원 수와 월급이 지난달과 모두 같아요.</p>
        ) : (
          <ul className="flex flex-col gap-3 text-base">
            {lines.map((l) => (
              <li key={l.text} className="flex gap-2">
                <span aria-hidden>{l.icon}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** 연도를 골라 1월~12월 막대로 보여 준다 (기록이 없는 달은 빈 칸). 선택한 달이 진하게 */
function MonthBars({ points, curPeriod, height = "h-48" }: { points: { period: string; value: number; title: string }[]; curPeriod?: string; height?: string }) {
  const years = [...new Set(points.map((p) => p.period.slice(0, 4)))].sort();
  const [picked, setPicked] = useState<string | null>(null);
  const year = picked && years.includes(picked) ? picked : (curPeriod?.slice(0, 4) ?? years[years.length - 1]);
  const max = Math.max(...points.filter((p) => p.period.startsWith(year)).map((p) => p.value), 1);
  return (
    <div className="flex flex-col gap-3">
      {years.length > 1 && (
        <div className="flex gap-1 text-sm">
          {years.map((y) => (
            <Button key={y} size="sm" variant={y === year ? "default" : "outline"} onClick={() => setPicked(y)}>
              {y}년
            </Button>
          ))}
        </div>
      )}
      <ul className={`flex ${height} items-end gap-0.5 pb-1 sm:gap-2`}>
        {Array.from({ length: 12 }, (_, i) => {
          const period = `${year}-${String(i + 1).padStart(2, "0")}`;
          const pt = points.find((p) => p.period === period);
          const on = period === curPeriod;
          return (
            <li key={period} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 sm:min-w-9">
              {pt && <span className={`text-[10px] tabular-nums text-muted-foreground ${on ? "" : "hidden sm:inline"}`}>{Math.round(pt.value / 10000).toLocaleString("ko-KR")}만</span>}
              <div
                className={`w-full max-w-12 rounded-t-md ${pt ? (on ? "bg-indigo-600" : "bg-indigo-300") : "bg-neutral-100"}`}
                style={{ height: pt ? `${Math.max((pt.value / max) * 75, 2)}%` : "2%" }}
                title={pt?.title ?? `${i + 1}월 기록 없음`}
              />
              <span className={`text-[11px] sm:text-xs ${on ? "font-bold" : "text-muted-foreground"}`}>{i + 1}월</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Trend({ stats, curPeriod }: { stats: MonthStat[]; curPeriod: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>월별 실지급액 추이</CardTitle>
        <CardDescription>달마다 직원에게 실제로 나간 금액의 합계예요. 연도를 골라 1월~12월을 볼 수 있어요.</CardDescription>
      </CardHeader>
      <CardContent>
        <MonthBars
          curPeriod={curPeriod}
          points={stats.map((s) => ({ period: s.period, value: s.netPay, title: `${periodText(s.period)} ${won(s.netPay)} · ${s.headcount}명` }))}
        />
      </CardContent>
    </Card>
  );
}

function Compare({ cur, prev }: { cur: MonthStat; prev: MonthStat }) {
  const earn = compareCategories(cur.earnings, prev.earnings);
  const ded = compareCategories(cur.deductions, prev.deductions);
  const people = compareEmployees(cur, prev);
  const news = people.filter((p) => p.kind === "new");
  const left = people.filter((p) => p.kind === "left");
  const changed = people.filter((p) => p.kind === "changed");
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <CategoryTable title="지급 항목 비교" cur={cur.period} prev={prev.period} rows={earn} />
        <CategoryTable title="공제 항목 비교" cur={cur.period} prev={prev.period} rows={ded} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>인원 변동</CardTitle>
            <CardDescription>
              {periodText(prev.period)} → {periodText(cur.period)} · 인원 {prev.headcount}명 → {cur.headcount}명
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <PeopleList title="새로 들어옴" tag="bg-emerald-50 text-emerald-700" rows={news} amount={(p) => p.cur} />
            <PeopleList title="이번 달 없음" tag="bg-neutral-100 text-neutral-600" rows={left} amount={(p) => p.prev} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>월급 변동</CardTitle>
            <CardDescription>두 달 모두 있는 직원 중 실지급액이 달라진 {changed.length}명이에요.</CardDescription>
          </CardHeader>
          <CardContent>
            {changed.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">지난달과 금액이 달라진 직원이 없어요.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 font-medium">직원</th>
                    <th className="py-2 text-right font-medium">{Number(prev.period.slice(5))}월</th>
                    <th className="py-2 text-right font-medium">{Number(cur.period.slice(5))}월</th>
                    <th className="py-2 text-right font-medium">차이</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.slice(0, 30).map((p) => (
                    <tr key={p.key} className="border-b last:border-0">
                      <td className="py-2 font-medium">
                        {p.name} <span className="text-xs font-normal text-muted-foreground">{p.company}</span>
                      </td>
                      <td className="py-2 text-right tabular-nums">{won(p.prev)}</td>
                      <td className="py-2 text-right tabular-nums">{won(p.cur)}</td>
                      <td className={`py-2 text-right tabular-nums ${tone(p.diff)}`}>
                        {signedWon(p.diff)} <span className="text-xs">({pctText(p.pct)})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {changed.length > 30 && <p className="mt-2 text-xs text-muted-foreground">변동이 큰 순서로 30명까지 보여요. (전체 {changed.length}명)</p>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function CategoryTable({ title, cur, prev, rows }: { title: string; cur: string; prev: string; rows: ReturnType<typeof compareCategories> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 font-medium">항목</th>
              <th className="py-2 text-right font-medium">{Number(prev.slice(5))}월</th>
              <th className="py-2 text-right font-medium">{Number(cur.slice(5))}월</th>
              <th className="py-2 text-right font-medium">차이</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.category} className="border-b last:border-0">
                <td className="py-2 font-medium">{r.category}</td>
                <td className="py-2 text-right tabular-nums">{won(r.prev)}</td>
                <td className="py-2 text-right tabular-nums">{won(r.cur)}</td>
                <td className={`py-2 text-right tabular-nums ${tone(r.diff)}`}>
                  {signedWon(r.diff)}
                  {r.diff !== 0 && <span className="ml-1 text-xs">({pctText(r.pct)})</span>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-4 text-center text-muted-foreground">
                  항목이 없어요.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function Companies({ cur, prev }: { cur: MonthStat; prev?: MonthStat }) {
  const rows = Object.entries(cur.byCompany).sort((a, b) => b[1].netPay - a[1].netPay);
  return (
    <Card>
      <CardHeader>
        <CardTitle>사업장별 실지급액</CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 font-medium">사업장</th>
              <th className="py-2 text-right font-medium">인원</th>
              <th className="py-2 text-right font-medium">실지급액</th>
              <th className="py-2 text-right font-medium">전월 대비</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, c]) => {
              const p = prev?.byCompany[name];
              return (
                <tr key={name} className="border-b last:border-0">
                  <td className="py-2 font-medium">{name}</td>
                  <td className="py-2 text-right tabular-nums">{c.headcount}명</td>
                  <td className="py-2 text-right tabular-nums">{won(c.netPay)}</td>
                  <td className={`py-2 text-right tabular-nums ${p ? tone(c.netPay - p.netPay) : "text-muted-foreground"}`}>
                    {p ? signedWon(c.netPay - p.netPay) : "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** 직원별 급여 변화: 왼쪽에서 직원을 고르면 달마다 지급·공제·실지급이 어떻게 달라졌는지 본다 */
function EmployeeView({ histories, empKey, onPick }: { histories: EmployeeHistory[]; empKey: string | null; onPick: (k: string) => void }) {
  const [q, setQ] = useState("");
  const list = histories.filter((h) => !q.trim() || h.name.includes(q.trim()));
  const sel = histories.find((h) => h.key === empKey) ?? list[0] ?? null;
  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <div className="flex flex-col gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="직원 이름 검색"
          className="rounded-lg border bg-white px-3 py-2 text-sm"
        />
        <ul className="flex max-h-[32rem] flex-col gap-2 overflow-y-auto">
          {list.map((h) => {
            const last = h.months[h.months.length - 1];
            const before = h.months[h.months.length - 2];
            const d = before ? last.netPay - before.netPay : 0;
            return (
              <li key={h.key}>
                <button
                  type="button"
                  onClick={() => onPick(h.key)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left ${
                    sel?.key === h.key ? "border-foreground bg-muted" : "bg-white hover:bg-neutral-50"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{h.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{h.company} · {h.months.length}개월</span>
                  </span>
                  <span className={`shrink-0 text-xs tabular-nums ${tone(d)}`}>{before ? signedWon(d) : ""}</span>
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">해당하는 직원이 없어요.</li>}
        </ul>
      </div>
      {sel && <EmployeeDetail h={sel} />}
    </div>
  );
}

function EmployeeDetail({ h }: { h: EmployeeHistory }) {
  const [range, setRange] = useState<3 | 6 | 12>(3);
  // 표는 기본으로 최근 3개월만 (12개월을 다 넣으면 복잡해서). 차트는 위에서 전체를 본다
  const shown = h.months.slice(-range);
  const multiYear = new Set(shown.map((m) => m.period.slice(0, 4))).size > 1;
  const cats = (pick: (m: EmployeeHistory["months"][number]) => Record<string, number>) => [...new Set(shown.flatMap((m) => Object.keys(pick(m))))];
  const earnCats = cats((m) => m.earnings);
  const dedCats = cats((m) => m.deductions);
  const row = (label: string, vals: number[], strong = false) => (
    <tr key={label} className={`border-b last:border-0 ${strong ? "font-semibold" : ""}`}>
      <td className="whitespace-nowrap py-2 pr-3">{label}</td>
      {vals.map((v, i) => {
        const d = i > 0 ? v - vals[i - 1] : 0;
        return (
          <td key={i} className="py-2 text-right tabular-nums">
            {won(v)}
            {d !== 0 && <span className={`block text-[11px] font-normal ${tone(d)}`}>{signedWon(d)}</span>}
          </td>
        );
      })}
    </tr>
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader>
          <CardDescription>{h.company}</CardDescription>
          <CardTitle className="text-xl">{h.name} · 월별 실지급액</CardTitle>
        </CardHeader>
        <CardContent>
          <MonthBars
            height="h-40"
            points={h.months.map((m) => ({ period: m.period, value: m.netPay, title: `${periodText(m.period)} ${won(m.netPay)}` }))}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>항목별 변화</CardTitle>
          <CardDescription>
            최근 {Math.min(range, h.months.length)}개월이에요. 작은 글씨는 바로 앞 달과의 차이예요.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 font-medium">항목</th>
                {shown.map((m) => (
                  <th key={m.period} className="py-2 text-right font-medium">{multiYear ? `${m.period.slice(2, 4)}년 ` : ""}{Number(m.period.slice(5))}월</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {earnCats.map((c) => row(c, shown.map((m) => m.earnings[c] ?? 0)))}
              {row("지급 합계", shown.map((m) => m.totalEarnings), true)}
              {dedCats.map((c) => row(c, shown.map((m) => m.deductions[c] ?? 0)))}
              {row("공제 합계", shown.map((m) => m.totalDeductions), true)}
              {row("실지급액", shown.map((m) => m.netPay), true)}
            </tbody>
          </table>
          {h.months.length > 3 && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">보기 기간</span>
              {([3, 6, 12] as const).map((n) => (
                <Button key={n} size="sm" variant={range === n ? "default" : "outline"} onClick={() => setRange(n)}>
                  최근 {n}개월
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PeopleList({ title, tag, rows, amount }: { title: string; tag: string; rows: ReturnType<typeof compareEmployees>; amount: (p: ReturnType<typeof compareEmployees>[number]) => number }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 font-semibold">
        <span className={`rounded-full px-2 py-0.5 text-xs ${tag}`}>{title}</span>
        {rows.length}명
      </p>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">없어요.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-2">
              <span>
                {p.name} <span className="text-xs text-muted-foreground">{p.company}</span>
              </span>
              <span className="tabular-nums text-muted-foreground">{won(amount(p))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
