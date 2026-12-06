// 앱 안의 브라우저에서 여는 PDF 링크. 주소 끝을 '이름.pdf'로 두어야 아이폰이 PDF로 알아보고 그 이름으로 저장한다
import { openSheets } from "@/lib/pdf/pdf-token";
import { pdfResponse } from "@/lib/pdf/payslip-pdf";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const sheets = openSheets(new URL(req.url).searchParams.get("t") ?? "");
  if (!sheets) {
    return new Response("PDF 링크가 만료됐어요. 명세서 화면으로 돌아가 'PDF로 저장'을 다시 눌러 주세요.", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return pdfResponse(sheets, decodeURIComponent(name).replace(/\.pdf$/i, ""), true);
}
