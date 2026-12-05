// 급여명세서 PDF 만들기. 브라우저가 명세서 내용을 보내면 PDF 파일로 돌려준다 (저장은 하지 않는다).
// - 보통 브라우저: fetch(JSON)로 받아 바로 내려받기
// - 카카오톡·네이버 앱 안(아이폰): 인쇄 창·내려받기가 막혀 있어서 폼을 제출해 PDF 화면을 그대로 연다 (inline)
import { renderPayslipsPdf, type PdfSheet } from "@/lib/pdf/payslip-pdf";

export const runtime = "nodejs";

const MAX_SHEETS = 300;
const MAX_BYTES = 5_000_000;

type Body = { fileName?: string; sheets?: PdfSheet[]; inline?: boolean };

async function readBody(req: Request): Promise<Body | null> {
  const type = req.headers.get("content-type") ?? "";
  const raw = type.includes("application/json")
    ? await req.text()
    : String((await req.formData()).get("data") ?? "");
  if (!raw || raw.length > MAX_BYTES) return null;
  try {
    return JSON.parse(raw) as Body;
  } catch {
    return null;
  }
}

/** 파일 이름에 못 쓰는 글자를 뺀다 */
const safeName = (name: string) => name.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120) || "급여명세서";

export async function POST(req: Request) {
  const body = await readBody(req);
  const sheets = body?.sheets;
  if (!Array.isArray(sheets) || sheets.length === 0 || sheets.length > MAX_SHEETS || !sheets.every((sh) => sh?.batch && sh?.employee && sh?.context)) {
    return new Response("명세서 내용이 올바르지 않아요.", { status: 400 });
  }
  const fileName = `${safeName(body!.fileName ?? "")}.pdf`;
  try {
    const pdf = await renderPayslipsPdf(sheets, fileName.replace(/\.pdf$/, ""));
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        // 한글 파일 이름은 filename*로 보낸다. filename은 한글을 못 읽는 오래된 브라우저용
        "Content-Disposition": `${body!.inline ? "inline" : "attachment"}; filename="payslip.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("PDF 만들기 실패", err);
    return new Response("PDF를 만들지 못했어요.", { status: 500 });
  }
}
