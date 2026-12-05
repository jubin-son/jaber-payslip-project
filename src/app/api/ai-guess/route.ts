// 확인·수정 화면: 숫자가 안 맞는 직원의 '원래 금액'을 AI(Gemini)가 예측한다.
// 예측일 뿐이고 금액을 고치지 않는다. 담당자는 이 예측을 참고해 세무사·노무사에게 다시 확인을 요청한다.
// 화면에서 이름·사번·생년월일은 빼고 금액·항목 이름만 보낸다 (src/app/review/ai-guess.tsx의 guessInputOf).
import { askGemini, GeminiError, isGeminiEnabled } from "@/lib/ai/gemini";

export const runtime = "nodejs";

const SYSTEM = `너는 한국 소규모 사업장 급여대장을 검산하는 도우미야.
급여대장에서 읽은 한 직원의 지급·공제 항목과 합계, 검산에서 나온 오류, 같은 직원의 지난달 값(있으면), 같은 달 다른 직원의 값(있으면)을 줄게.
숫자가 안 맞는 원인이 된 칸을 찾고 그 칸의 '원래 금액'을 예측해.

알아 둘 것
- 금액 단위는 원. 지급합계 = 지급 항목 합, 공제합계 = 공제 항목 합, 실지급액 = 지급합계 − 공제합계가 맞아야 한다.
- 흔한 실수: 자릿수 오타(0을 하나 더/덜), 이웃한 두 숫자 자리 바뀜, 한 자리 오타, 천원 단위로 적음, 항목 빠짐, 합계 칸만 틀림.
- 2026년 근로자 부담 요율(참고): 국민연금 4.75%, 건강보험 3.595%, 장기요양 = 건강보험의 13.14%, 고용보험 0.9%, 지방소득세 = 소득세의 10%. 식대 비과세 한도 월 20만원.
- 지난달 같은 항목 금액, 다른 직원의 같은 항목 금액이 강한 단서다.
- 정답을 모를 수 있다. 근거가 약하면 confidence를 "낮음"으로 하고, 원인을 모르겠으면 guesses를 비워라. 지어내지 마라.

답 규칙
- field는 주어진 칸 이름(earnings.0, deductions.2, totalEarnings, totalDeductions, netPay) 중에서만 고른다.
- current는 지금 적힌 금액, predicted는 예측한 원래 금액(정수).
- reason은 사장님이 읽을 쉬운 한국어 한두 문장. 계산 근거를 숫자로 보여 준다.
- guesses는 가능성 높은 것부터 최대 3개. summary는 한 문장.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    guesses: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          field: { type: "STRING" },
          label: { type: "STRING" },
          current: { type: "NUMBER" },
          predicted: { type: "NUMBER" },
          reason: { type: "STRING" },
          confidence: { type: "STRING", enum: ["높음", "보통", "낮음"] },
        },
        required: ["field", "label", "current", "predicted", "reason", "confidence"],
      },
    },
  },
  required: ["summary", "guesses"],
};

export type AiGuess = {
  field: string;
  label: string;
  current: number;
  predicted: number;
  reason: string;
  confidence: "높음" | "보통" | "낮음";
};
export type AiGuessResult = { summary: string; guesses: AiGuess[] };

const FIELD = /^(earnings|deductions)\.\d{1,3}$|^(totalEarnings|totalDeductions|netPay)$/;

export async function POST(req: Request) {
  if (!isGeminiEnabled()) return new Response("AI 예측이 아직 준비되지 않았어요.", { status: 501 });
  const raw = await req.text();
  if (!raw || raw.length > 30_000) return new Response("잘못된 요청이에요.", { status: 400 });

  try {
    const text = await askGemini({
      system: SYSTEM,
      turns: [{ role: "user", text: raw }],
      json: SCHEMA,
      maxOutputTokens: 1500,
    });
    const parsed = JSON.parse(text) as AiGuessResult;
    const guesses = (Array.isArray(parsed.guesses) ? parsed.guesses : [])
      .filter((g) => FIELD.test(g.field) && Number.isFinite(g.current) && Number.isFinite(g.predicted) && g.current !== g.predicted)
      .slice(0, 3)
      .map((g) => ({ ...g, predicted: Math.round(g.predicted), current: Math.round(g.current) }));
    return Response.json({ summary: String(parsed.summary ?? ""), guesses } satisfies AiGuessResult);
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    if (status !== 429 && status !== 504) console.error("AI 예측 오류", err);
    return new Response("AI 예측을 받지 못했어요.", { status: status === 429 || status === 504 ? status : 502 });
  }
}
