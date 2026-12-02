// 직원이 명세서를 보다가 담당자에게 문의를 보낸다. 명세서를 열 때 쓴 비밀번호로 본인인지 다시 확인한다.
import { NextResponse } from "next/server";
import { matchesSecret } from "@/app/p/[id]/verify";
import { addInquiry, countInquiries, getShare, isShareEnabled } from "@/lib/share/server";
import { cleanInquiry, MAX_INQUIRIES_PER_SLIP } from "@/lib/inquiry";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  if (!isShareEnabled()) return NextResponse.json({}, { status: 501 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { secret?: unknown; items?: unknown; message?: unknown } | null;
  const secret = typeof body?.secret === "string" ? body.secret : "";
  const inquiry = cleanInquiry(body?.items, body?.message);
  if (!inquiry) return NextResponse.json({}, { status: 400 });
  try {
    const row = await getShare(id);
    if (!row) return NextResponse.json({}, { status: 404 });
    if (!matchesSecret(row.secret_births, row.secret_phone_tails, secret)) return NextResponse.json({}, { status: 401 });
    if ((await countInquiries(id)) >= MAX_INQUIRIES_PER_SLIP) return NextResponse.json({}, { status: 429 });
    await addInquiry({ share_id: id, ...inquiry });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({}, { status: 502 });
  }
}
