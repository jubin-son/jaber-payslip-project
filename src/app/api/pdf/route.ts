// 급여명세서 PDF 만들기. 브라우저가 명세서 내용을 보내면 PDF 파일로 돌려준다 (저장은 하지 않는다).
// - 보통 브라우저: fetch(JSON)로 받아 바로 내려받기
// - 카카오톡·네이버 앱 안: PDF 링크(api/pdf/link)로 연다. 링크를 못 만들 때만 폼을 제출해 PDF 화면을 연다 (inline)
import { isValidSheets, pdfResponse, type PdfSheet } from "@/lib/pdf/payslip-pdf";

export const runtime = "nodejs";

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

export async function POST(req: Request) {
  const body = await readBody(req);
  if (!body || !isValidSheets(body.sheets)) {
    return new Response("명세서 내용이 올바르지 않아요.", { status: 400 });
  }
  return pdfResponse(body.sheets, body.fileName ?? "", Boolean(body.inline));
}
