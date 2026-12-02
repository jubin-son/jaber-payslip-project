// 담당자 화면용: 보낸 명세서에 직원이 남긴 문의
import { NextResponse } from "next/server";
import { getInquiries, isShareEnabled } from "@/lib/share/server";

export async function GET(req: Request) {
  if (!isShareEnabled()) return NextResponse.json([], { status: 501 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .filter((i) => /^[A-Za-z0-9_-]{16,64}$/.test(i))
    .slice(0, 500);
  try {
    return NextResponse.json(await getInquiries(ids));
  } catch (err) {
    console.error(err);
    return NextResponse.json([], { status: 502 });
  }
}
