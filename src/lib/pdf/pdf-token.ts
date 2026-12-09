// 카카오톡 같은 앱 안의 브라우저용 'PDF 링크'.
// 아이폰 카톡 브라우저는 폼 제출(POST)로 받은 PDF를 빈 화면으로 보여 주지만, 보통 링크(GET)로 연 PDF는 잘 보여 준다.
// 그래서 명세서 내용을 암호화해 링크 안에 넣고, 그 링크를 열면 서버가 풀어서 PDF를 만든다.
// - 서버에 아무것도 저장하지 않는다
// - 암호화돼 있어서 주소가 기록에 남아도 내용은 읽을 수 없다
// - 15분이 지나면 열리지 않는다
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { PdfSheet } from "./payslip-pdf";

const TTL_MS = 15 * 60 * 1000;
/** 주소가 너무 길면 일부 브라우저가 못 연다. 한 사람 명세서는 이보다 훨씬 짧다 */
export const MAX_TOKEN_LENGTH = 12_000;

function key(): Buffer | null {
  const secret = process.env.PDF_TOKEN_SECRET || process.env.SUPABASE_SECRET_KEY;
  return secret ? createHash("sha256").update(`jaber-pdf-link:${secret}`).digest() : null;
}

export const isPdfLinkEnabled = () => key() !== null;

type Packed = { exp: number; sheets: PdfSheet[] };

export function sealSheets(sheets: PdfSheet[]): string | null {
  const k = key();
  if (!k) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const plain = deflateRawSync(Buffer.from(JSON.stringify({ exp: Date.now() + TTL_MS, sheets } satisfies Packed)));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** 풀지 못하거나 기간이 지났으면 null */
export function openSheets(token: string): PdfSheet[] | null {
  const k = key();
  if (!k || token.length > MAX_TOKEN_LENGTH) return null;
  try {
    const raw = Buffer.from(token, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    const packed = JSON.parse(inflateRawSync(plain).toString()) as Packed;
    return packed.exp > Date.now() && Array.isArray(packed.sheets) ? packed.sheets : null;
  } catch {
    return null;
  }
}
