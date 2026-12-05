// 사업주 데이터 읽기·저장. 브라우저의 cloud-sync(src/lib/cloud-sync.ts)가 부른다.
// (시연용: 로그인이 없어서 사업장코드만 알면 부를 수 있다. 실제 서비스에서는 로그인한 사업주 본인 것만 읽고 쓰게 막아야 한다)
import { NextResponse } from "next/server";
import { getOwnerData, isOwnerDataEnabled, OwnerDataError, putOwnerData } from "@/lib/owner-data/server";
import { CLOUD_KEYS } from "@/lib/cloud-keys";

const OWNER_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** 한 항목 최대 크기. 월별 명세서 기록이 가장 크다 (직원 수십 명 × 수십 달) */
const MAX_BYTES = 4_000_000;

function failed(err: unknown) {
  console.error(err);
  // 표가 없으면 PostgREST가 404(또는 42P01)를 준다. 브라우저는 '저장소 준비 안 됨'으로 보여 준다
  const missing = err instanceof OwnerDataError && (err.status === 404 || /42P01|does not exist|schema cache/.test(err.message));
  return NextResponse.json({ error: missing ? "저장소 표가 아직 없어요" : "저장소에 연결하지 못했어요" }, { status: missing ? 503 : 502 });
}

export async function GET(req: Request) {
  if (!isOwnerDataEnabled()) return NextResponse.json({ error: "저장소가 설정되지 않았어요" }, { status: 501 });
  const owner = new URL(req.url).searchParams.get("owner") ?? "";
  if (!OWNER_RE.test(owner)) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  try {
    const rows = await getOwnerData(owner);
    const data: Record<string, { value: unknown; updatedAt: string }> = {};
    for (const r of rows) if ((CLOUD_KEYS as readonly string[]).includes(r.key)) data[r.key] = { value: r.value, updatedAt: r.updated_at };
    return NextResponse.json({ data });
  } catch (err) {
    return failed(err);
  }
}

export async function PUT(req: Request) {
  if (!isOwnerDataEnabled()) return NextResponse.json({ error: "저장소가 설정되지 않았어요" }, { status: 501 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "너무 커요" }, { status: 413 });
  let body: { owner?: unknown; key?: unknown; value?: unknown } | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // 아래에서 잘못된 요청으로 처리
  }
  if (
    !body ||
    typeof body.owner !== "string" ||
    !OWNER_RE.test(body.owner) ||
    typeof body.key !== "string" ||
    !(CLOUD_KEYS as readonly string[]).includes(body.key) ||
    body.value === undefined
  ) {
    return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  }
  try {
    const updatedAt = await putOwnerData(body.owner, body.key, body.value);
    return NextResponse.json({ updatedAt });
  } catch (err) {
    return failed(err);
  }
}
