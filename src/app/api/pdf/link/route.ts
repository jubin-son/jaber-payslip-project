// 앱 안의 브라우저용: 명세서 내용을 받아 15분 동안 열 수 있는 PDF 링크를 돌려준다 (src/lib/pdf/pdf-token.ts)
import { NextResponse } from "next/server";
import { isValidSheets, safeName } from "@/lib/pdf/payslip-pdf";
import { isPdfLinkEnabled, MAX_TOKEN_LENGTH, sealSheets } from "@/lib/pdf/pdf-token";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!isPdfLinkEnabled()) return NextResponse.json({}, { status: 501 });
  const body = (await req.json().catch(() => null)) as { fileName?: string; sheets?: unknown } | null;
  if (!isValidSheets(body?.sheets)) return NextResponse.json({ error: "명세서 내용이 올바르지 않아요." }, { status: 400 });
  const token = sealSheets(body.sheets);
  // 너무 길면(여러 명 한꺼번에) 링크로 못 연다. 브라우저가 예전 방식으로 연다
  if (!token || token.length > MAX_TOKEN_LENGTH) return NextResponse.json({}, { status: 413 });
  const name = encodeURIComponent(`${safeName(body.fileName ?? "")}.pdf`);
  return NextResponse.json({ url: `/api/pdf/view/${name}?t=${token}` });
}
