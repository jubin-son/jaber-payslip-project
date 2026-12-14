// 서버 전용: Gemini 호출 한곳에 모음. 챗봇(api/chat)과 오류 금액 AI 예측(api/ai-guess)이 같이 쓴다.
// 키(GEMINI_API_KEY)는 서버에서만 쓴다. 패키지 없이 REST로 부른다.
// 무료 등급은 보낸 내용이 Google 서비스 개선에 쓰일 수 있어서, 직원 이름 같은 개인정보는 보내지 않는다.

const KEY = process.env.GEMINI_API_KEY;
// 12/5 무료 등급에서 재 보니 Flash(3.5·3.8)는 답이 5~40초로 들쭉날쭉했고, Flash-Lite는 1~3초로 일정했다.
// 앱 안내·금액 추정은 Lite로 충분해서 Lite를 기본으로 쓴다. 바꾸려면 GEMINI_MODEL에 모델 이름을 넣는다
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export const isGeminiEnabled = () => Boolean(KEY);

export type GeminiTurn = { role: "user" | "model"; text: string };

export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Gemini에게 묻고 글자 답을 돌려준다.
 * json에 스키마를 주면 그 모양의 JSON 글자로 답한다.
 * 실패하면 GeminiError(status: 429 한도 초과, 504 시간 초과, 502 그 밖)
 */
export async function askGemini({
  system,
  turns,
  json,
  maxOutputTokens = 2048,
  timeoutMs = 25_000,
}: {
  system: string;
  turns: GeminiTurn[];
  json?: object;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<string> {
  if (!KEY) throw new GeminiError(501, "GEMINI_API_KEY가 없어요");
  const call = () =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
      // Gemini가 가끔 답을 안 주고 붙잡고 있어서 시간이 지나면 끊는다
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
        generationConfig: {
          maxOutputTokens,
          // 앱 안내·금액 추정이라 오래 생각할 필요가 없다. 생각을 줄여 빨리 답하게 한다
          thinkingConfig: { thinkingLevel: "low" },
          ...(json ? { responseMimeType: "application/json", responseSchema: json } : {}),
        },
      }),
    });
  let res: Response;
  try {
    res = await call();
    // 503은 Gemini가 잠깐 붐빌 때 나온다. 조금 쉬었다가 두 번까지 다시 묻는다
    for (let n = 1; n <= 2 && res.status === 503; n++) {
      await new Promise((r) => setTimeout(r, n * 800));
      res = await call();
    }
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") throw new GeminiError(504, "시간 초과");
    throw new GeminiError(502, String(err));
  }
  if (res.status === 429) throw new GeminiError(429, "한도 초과");
  if (!res.ok) throw new GeminiError(502, `Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
  if (!text) throw new GeminiError(502, "빈 답");
  return text;
}
