// 업로드 '수당 매핑' 단계: 사전에서 못 찾은 급여대장 항목 이름을 어느 표준 항목(계정과목)에 넣을지 AI(Gemini)가 추천한다.
// 추천일 뿐이고 담당자가 고르기 전에는 반영하지 않는다. 직원 이름·금액은 보내지 않고 항목 이름과 지급/공제 구분만 보낸다.
import { askGemini, GeminiError, isGeminiEnabled } from "@/lib/ai/gemini";
import { DEDUCTION_CATEGORIES, EARNING_CATEGORIES } from "@/types/payroll";

export const runtime = "nodejs";

export type AiMapItem = { label: string; side: "earning" | "deduction" };
export type AiMapSuggestion = { label: string; category: string; taxFree: boolean; reason: string; confidence: "높음" | "보통" | "낮음" };

const SYSTEM = `너는 한국 소규모 사업장 급여대장의 항목 이름을 표준 항목(계정과목)에 연결하는 도우미야.
급여대장 열 이름과, 그 열이 지급 구역에 있었는지 공제 구역에 있었는지를 줄게. 각 항목을 아래 표준 항목 중 하나에 연결해.

지급 표준 항목: ${EARNING_CATEGORIES.join(", ")}
공제 표준 항목: ${DEDUCTION_CATEGORIES.join(", ")}
명세서에 넣지 않을 항목: 무시 (사업주 부담분, 합계·소계, 금액이 아닌 정보 등)

알아 둘 것
- 지급 구역 항목은 지급 표준 항목에, 공제 구역 항목은 공제 표준 항목에 연결한다. 확실히 반대쪽이거나 명세서에 넣으면 안 될 때만 다른 쪽이나 '무시'로.
- 예: 시간외수당·OT → 연장근로수당, 야근수당 → 야간근로수당, 특근수당 → 휴일근로수당, 중식대·식비 → 식대, 자가운전보조금 → 차량유지비, 성과급·인센티브 → 상여금, 가불·경조회비·기숙사비 → 기타공제, 주민세(특별징수) → 지방소득세.
- 딱 맞는 항목이 없으면 기타지급/기타공제.
- taxFree는 식대·차량유지비처럼 보통 비과세로 처리하는 지급 항목일 때만 true.
- reason은 사장님이 읽을 쉬운 한국어 한 문장.
- 확신이 없으면 confidence를 "낮음"으로. 지어내지 마라.`;

const CATEGORIES = [...EARNING_CATEGORIES, ...DEDUCTION_CATEGORIES, "무시"];

const SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          label: { type: "STRING" },
          category: { type: "STRING", enum: CATEGORIES },
          taxFree: { type: "BOOLEAN" },
          reason: { type: "STRING" },
          confidence: { type: "STRING", enum: ["높음", "보통", "낮음"] },
        },
        required: ["label", "category", "taxFree", "reason", "confidence"],
      },
    },
  },
  required: ["items"],
};

const MAX_ITEMS = 60;

export async function POST(req: Request) {
  if (!isGeminiEnabled()) return new Response("AI 추천이 아직 준비되지 않았어요.", { status: 501 });
  let items: AiMapItem[];
  try {
    const body = (await req.json()) as { items?: AiMapItem[] };
    items = (Array.isArray(body.items) ? body.items : [])
      .filter((i) => typeof i?.label === "string" && i.label.trim() && (i.side === "earning" || i.side === "deduction"))
      .slice(0, MAX_ITEMS)
      .map((i) => ({ label: i.label.trim().slice(0, 40), side: i.side }));
  } catch {
    return new Response("잘못된 요청이에요.", { status: 400 });
  }
  if (items.length === 0) return Response.json({ items: [] });

  const question = items.map((i) => `- ${i.label} (${i.side === "earning" ? "지급 구역" : "공제 구역"})`).join("\n");
  try {
    const text = await askGemini({ system: SYSTEM, turns: [{ role: "user", text: question }], json: SCHEMA, maxOutputTokens: 2000 });
    const parsed = JSON.parse(text) as { items?: AiMapSuggestion[] };
    const asked = new Set(items.map((i) => i.label));
    const out = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((s) => asked.has(s.label) && CATEGORIES.includes(s.category))
      .map((s) => ({
        label: s.label,
        category: s.category,
        taxFree: Boolean(s.taxFree) && (EARNING_CATEGORIES as readonly string[]).includes(s.category),
        reason: String(s.reason ?? "").slice(0, 200),
        confidence: (["높음", "보통", "낮음"] as const).includes(s.confidence) ? s.confidence : "낮음",
      }));
    return Response.json({ items: out });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    if (status === 429) return new Response("AI 요청이 많아 잠시 쉬는 중이에요. 1분 뒤에 다시 눌러 주세요.", { status });
    if (status === 504) return new Response("AI 답이 늦어지고 있어요. 잠시 후 다시 눌러 주세요.", { status });
    console.error("AI 매핑 오류", err);
    return new Response("AI 추천을 받지 못했어요.", { status: 502 });
  }
}
