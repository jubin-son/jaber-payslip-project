// 서버 전용: 급여명세서를 진짜 PDF 파일로 만든다 (src/app/api/pdf에서만 쓴다).
// 브라우저 인쇄 창은 카카오톡·네이버 앱 안에서 안 열려서, 서버가 파일을 만들어 내려준다.
// 화면의 명세서(src/app/payslips/payslip-card.tsx)와 같은 내용·순서로 그린다. 한 직원이 A4 한 쪽.
import path from "node:path";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
// pdfkit은 기본 글꼴(Helvetica)을 실행 중에 require로 따로 불러오는데, Vercel 배포에는 이 파일이 빠져서
// 배포 주소에서만 PDF가 500으로 실패했다(12/10). 직접 import해서 등록하면 배포에 함께 실린다.
// pdfkit은 next.config의 serverExternalPackages에 있어 react-pdf와 같은 pdfkit을 쓴다
import { registerStdFonts } from "pdfkit";
import Helvetica from "pdfkit/standard-fonts/Helvetica";
import HelveticaBold from "pdfkit/standard-fonts/HelveticaBold";
import HelveticaBoldOblique from "pdfkit/standard-fonts/HelveticaBoldOblique";
import HelveticaOblique from "pdfkit/standard-fonts/HelveticaOblique";
import { dateText, identityParts, periodText, won } from "@/lib/format";
import { calcMethodOf, overtimeRuleText, type StatementContext } from "@/lib/wage-statement";
import type { EmployeePay, PayItem, PayrollBatch } from "@/types/payroll";

export type PdfSheet = { batch: PayrollBatch; employee: EmployeePay; context: StatementContext };

const FONT = "Pretendard";
let registered = false;
function registerFonts() {
  if (registered) return;
  registerStdFonts(Helvetica, HelveticaBold, HelveticaOblique, HelveticaBoldOblique);
  const dir = path.join(process.cwd(), "src/fonts");
  Font.register({
    family: FONT,
    fonts: [
      { src: path.join(dir, "Pretendard-Regular.ttf"), fontWeight: 400 },
      { src: path.join(dir, "Pretendard-SemiBold.ttf"), fontWeight: 600 },
    ],
  });
  // 한글은 글자 사이 어디서나 줄을 바꿀 수 있게 한다 (기본값은 영어 단어 기준이라 긴 한글이 넘친다)
  Font.registerHyphenationCallback((word) => Array.from(word).flatMap((ch) => [ch, ""]).slice(0, -1));
  registered = true;
}

const gray = "#71717a";
const line = "#e4e4e7";
const muted = "#f4f4f5";

const s = StyleSheet.create({
  page: { fontFamily: FONT, fontSize: 10, color: "#18181b", padding: 40, lineHeight: 1.45 },
  small: { fontSize: 8.5, color: gray },
  gray: { color: gray },
  title: { fontSize: 17, fontWeight: 600, lineHeight: 1.3, marginTop: 2, marginBottom: 4 },
  block: { borderTopWidth: 1, borderTopColor: line, paddingTop: 12, marginTop: 14 },
  net: { backgroundColor: muted, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, marginTop: 14 },
  netAmount: { fontSize: 18, fontWeight: 600 },
  cols: { flexDirection: "row", gap: 14, marginTop: 16, alignItems: "flex-start" },
  col: { flex: 1 },
  colTitle: { fontWeight: 600, marginBottom: 6 },
  list: { borderWidth: 1, borderColor: line, borderRadius: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 8, paddingVertical: 6, paddingHorizontal: 9 },
  rowLine: { borderTopWidth: 1, borderTopColor: line },
  total: { backgroundColor: muted, fontWeight: 600 },
  tag: { fontSize: 7.5, color: gray, backgroundColor: muted, paddingHorizontal: 3, borderRadius: 2 },
  foot: { fontSize: 8.5, color: gray, marginTop: 12 },
});

function Rows({ title, items, total, totalLabel, methodOf }: {
  title: string;
  items: PayItem[];
  total: number;
  totalLabel: string;
  methodOf?: (it: PayItem) => string | undefined;
}) {
  return (
    <View style={s.col}>
      <Text style={s.colTitle}>{title}</Text>
      <View style={s.list}>
        {items.length === 0 && (
          <View style={s.row}>
            <Text style={s.gray}>항목이 없어요</Text>
          </View>
        )}
        {items.map((it, i) => {
          const method = methodOf?.(it);
          return (
            <View key={i} style={[s.row, ...(i > 0 ? [s.rowLine] : [])]} wrap={false}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Text>{it.label}</Text>
                  {it.taxFree && <Text style={s.tag}>비과세</Text>}
                </View>
                {method && <Text style={s.small}>{method}</Text>}
              </View>
              <Text>{won(it.amount)}</Text>
            </View>
          );
        })}
        <View style={[s.row, s.total, ...(items.length > 0 ? [s.rowLine] : [])]} wrap={false}>
          <Text>{totalLabel}</Text>
          <Text>{won(total)}</Text>
        </View>
      </View>
    </View>
  );
}

function Sheet({ batch, employee: e, context: ctx }: PdfSheet) {
  const w = e.workInfo;
  const work = [
    w?.workDays ? `근무 ${w.workDays}일` : null,
    w?.workHours ? `근로 ${w.workHours}시간` : null,
    w?.overtimeHours ? `연장 ${w.overtimeHours}시간` : null,
    w?.hourlyWage ? `시급 ${won(w.hourlyWage)}` : null,
  ].filter(Boolean);
  const idInfo = identityParts(e);
  const docTitle = ctx.businessIncome ? "사업소득 지급명세서" : "급여명세서";
  const rule = overtimeRuleText(e, ctx);
  const role = [e.department, e.position].filter(Boolean).join(" ");

  return (
    <Page size="A4" style={s.page}>
      <Text style={s.gray}>{batch.companyName}</Text>
      <Text style={s.title}>
        {periodText(batch.payPeriod)} {docTitle}
      </Text>
      <Text style={s.gray}>지급일 {dateText(batch.payDate)}</Text>

      <View style={s.block}>
        <Text>
          <Text style={{ fontWeight: 600 }}>{e.name}</Text>
          {role && <Text style={s.gray}> · {role}</Text>}
        </Text>
        {idInfo.length > 0 && <Text style={s.small}>{idInfo.join(" · ")}</Text>}
        {work.length > 0 && <Text style={s.small}>{work.join(" · ")}</Text>}
      </View>

      <View style={s.net}>
        <Text style={s.small}>실지급액</Text>
        <Text style={s.netAmount}>{won(e.netPay)}</Text>
      </View>

      <View style={s.cols}>
        <Rows title="지급 내역" items={e.earnings} total={e.totalEarnings} totalLabel="지급 합계" methodOf={(it) => calcMethodOf(it, e, ctx)} />
        <Rows title="공제 내역" items={e.deductions} total={e.totalDeductions} totalLabel="공제 합계" />
      </View>

      {rule && <Text style={s.foot}>{rule}</Text>}
      <Text style={s.foot}>문의는 급여 담당자에게 해 주세요.</Text>
    </Page>
  );
}

export async function renderPayslipsPdf(sheets: PdfSheet[], title: string): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(
    <Document title={title} author={sheets[0]?.batch.companyName} creator="자버 급여명세서" producer="자버 급여명세서">
      {sheets.map((sh, i) => (
        <Sheet key={i} {...sh} />
      ))}
    </Document>,
  );
}

const MAX_SHEETS = 300;

/** 브라우저가 보낸 명세서 목록이 PDF로 만들 수 있는 모양인지 */
export function isValidSheets(sheets: unknown): sheets is PdfSheet[] {
  return (
    Array.isArray(sheets) &&
    sheets.length > 0 &&
    sheets.length <= MAX_SHEETS &&
    sheets.every((sh) => sh?.batch && sh?.employee && sh?.context)
  );
}

/** 파일 이름에 못 쓰는 글자를 뺀다 */
export const safeName = (name: string) => name.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120) || "급여명세서";

/** PDF를 만들어 응답으로 돌려준다. inline: 화면에 열기 / 아니면 내려받기 */
export async function pdfResponse(sheets: PdfSheet[], name: string, inline: boolean): Promise<Response> {
  const fileName = `${safeName(name)}.pdf`;
  try {
    const pdf = await renderPayslipsPdf(sheets, fileName.replace(/\.pdf$/, ""));
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        // 한글 파일 이름은 filename*로 보낸다. filename은 한글을 못 읽는 오래된 브라우저용
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="payslip.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("PDF 만들기 실패", err);
    return new Response("PDF를 만들지 못했어요.", { status: 500 });
  }
}
