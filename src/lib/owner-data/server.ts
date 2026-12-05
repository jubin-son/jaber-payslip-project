// 서버 전용: 사업주 데이터(기본 관리·명부·월별 기록 등)를 Supabase owner_data 표에 저장하고 읽는다.
// 비밀 키를 쓰므로 브라우저 코드에서 import하면 안 된다. API 라우트(src/app/api/owner-data)에서만 쓴다.

const URL_ = process.env.SUPABASE_URL?.replace(/\/$/, "");
const KEY = process.env.SUPABASE_SECRET_KEY;
const TABLE = "owner_data";

export function isOwnerDataEnabled(): boolean {
  return Boolean(URL_ && KEY);
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { apikey: KEY!, "Content-Type": "application/json", ...extra };
  // 예전 형식(service_role JWT) 키는 Authorization 헤더도 필요하다
  if (KEY!.startsWith("eyJ")) h.Authorization = `Bearer ${KEY}`;
  return h;
}

/** 표가 아직 없을 때(SQL을 안 돌렸을 때)를 구분하려고 상태 코드를 같이 넘긴다 */
export class OwnerDataError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function rest(path: string, init: RequestInit & { prefer?: string } = {}): Promise<Response> {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init,
    headers: headers(init.prefer ? { Prefer: init.prefer } : undefined),
    cache: "no-store",
  });
  if (!res.ok) throw new OwnerDataError(res.status, `Supabase ${res.status}: ${await res.text()}`);
  return res;
}

export type OwnerDataRow = { key: string; value: unknown; updated_at: string };

export async function getOwnerData(owner: string): Promise<OwnerDataRow[]> {
  const res = await rest(`${TABLE}?owner=eq.${encodeURIComponent(owner)}&select=key,value,updated_at`);
  return (await res.json()) as OwnerDataRow[];
}

export async function putOwnerData(owner: string, key: string, value: unknown): Promise<string> {
  const updated_at = new Date().toISOString();
  await rest(`${TABLE}?on_conflict=owner,key`, {
    method: "POST",
    body: JSON.stringify([{ owner, key, value, updated_at }]),
    prefer: "resolution=merge-duplicates,return=minimal",
  });
  return updated_at;
}
