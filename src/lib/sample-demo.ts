// 첫 화면 '파일 없이 샘플로 해보기'에서만 쓰는 준비물. 모두 가상 데이터다.
// 샘플을 처음 변환해도 대시보드·4대보험·AI 추천·발송이 다 보이게 한다.
import { archiveBatches, archiveKeyOf, isArchived } from "@/lib/archive-store";
import { getOwner, rosterStore } from "@/lib/hr-store";
import type { JaberEmployee } from "@/lib/jaber-db";
import { normalizeLabel } from "@/lib/parser/dictionary";
import { extractFiles } from "@/lib/parser/extract";
import { readFile } from "@/lib/parser/read-file";

/** '샘플로 해보기'가 올리는 파일 이름 */
export const SAMPLE_FILE = "샘플_급여대장_2026-11.xlsx";
const LAST_MONTH_FILE = "샘플_급여대장_2026-10.xlsx";
const SAMPLE_COMPANY = "JB-1037";

/** 샘플 급여대장에만 있는, 사전에 없는 항목. 전에 연결해 뒀어도 샘플에서는 늘 AI 추천부터 보여 준다 */
const SAMPLE_NEW_ITEM = normalizeLabel("우수사원포상금");
export const withoutSampleItem = <T extends { label: string }>(links: T[]): T[] => links.filter((l) => normalizeLabel(l.label) !== SAMPLE_NEW_ITEM);

// 일용직 두 명은 자버 직원연락처에 없어서 연락처를 채워 준다.
// 제도인은 생년월일이 없어 발송하지 못하는 예시로 그대로 둔다.
const CONTACTS: Record<string, Pick<JaberEmployee, "birthDate" | "phone" | "email">> = {
  변수람: { birthDate: "1979-01-26", phone: "010-0000-6184", email: "sample.byeon@example.com" },
  하민인: { birthDate: "2004-03-14", phone: "010-0000-7529", email: "sample.ha@example.com" },
};

/** 샘플 일용직의 빈 연락처를 채운다. 사업주가 연락처를 하나라도 적어 둔 직원은 그대로 둔다 */
export function withSampleContact(e: JaberEmployee): JaberEmployee {
  const c = e.companyCode === SAMPLE_COMPANY ? CONTACTS[e.name] : undefined;
  if (!c || e.phone || e.email) return e;
  return { ...e, ...c, birthDate: e.birthDate ?? c.birthDate, kakaoConsent: true };
}

/** 지난달(10월) 샘플 기록을 월별 기록에 넣는다. 이미 10월 기록이 있으면 건드리지 않는다 */
export async function addSampleLastMonth(): Promise<void> {
  const res = await fetch("/samples/sample-payroll-2026-10.xlsx");
  if (!res.ok) throw new Error(String(res.status));
  const raw = await readFile(new File([await res.blob()], LAST_MONTH_FILE));
  const { batches } = extractFiles([raw], rosterStore.get(), getOwner()?.workplaces);
  const fresh = batches.filter((b) => b.companyCode === SAMPLE_COMPANY && !isArchived(archiveKeyOf(b)));
  archiveBatches(fresh, new Set(fresh.flatMap((b) => b.employees.map((e) => e.id))));
}
