// 지난달과 다른 점 경고와 4대보험 신고 할 일을 여러 달 급여대장으로 확인하는 스크립트.
// 사용법: npx tsx scripts/check-month-diff.ts <월별 급여대장 폴더>
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readBytesAsync } from "../src/lib/parser/read-file";
import { extractFiles } from "../src/lib/parser/extract";
import { compareMonths, findPrevBatch } from "../src/lib/month-diff";
import { insuranceTasks } from "../src/lib/insurance-tasks";

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error("폴더 경로를 넣어 주세요");
  const names = readdirSync(dir).filter((n) => !n.startsWith(".") && statSync(join(dir, n)).isFile()).sort();
  const files = await Promise.all(names.map((n) => readBytesAsync(n, new Uint8Array(readFileSync(join(dir, n))))));
  const { batches } = extractFiles(files);
  for (const b of [...batches].sort((x, y) => x.payPeriod.localeCompare(y.payPeriod))) {
    const prev = findPrevBatch(b, batches, []);
    if (!prev) {
      console.log(`\n■ ${b.companyName} ${b.payPeriod}: 지난달 없음`);
      continue;
    }
    const d = compareMonths(b, prev);
    console.log(`\n■ ${b.companyName} ${b.payPeriod} (비교 ${d.prevPeriod})`);
    for (const l of d.left) console.log(`   [빠진 직원] ${l.name}`);
    for (const e of d.employees) for (const n of e.notes) console.log(`   ${e.name} ${n.level === "warning" ? "확인" : "참고"}: ${n.text}`);
  }
  console.log("\n■ 4대보험 신고 할 일");
  for (const t of insuranceTasks(batches)) console.log(`   ${t.kind} ${t.name} (${t.companyName}) ${t.deadline}까지 — ${t.reason}`);
}

void main();
