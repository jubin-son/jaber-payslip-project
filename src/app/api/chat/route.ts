// 챗봇: 화면의 대화를 받아 Gemini에게 묻고 답을 돌려준다. 대화는 저장하지 않는다.
// 키(GEMINI_API_KEY)가 없으면 501을 돌려주고 화면은 '준비 중'을 보여 준다.
import { CHAT_SYSTEM_PROMPT, payrollContextPrompt } from "@/lib/ai/chat-prompt";
import { askGemini, GeminiError, isGeminiEnabled, type GeminiTurn } from "@/lib/ai/gemini";

export const runtime = "nodejs";

const MAX_TURNS = 20;
const MAX_CHARS = 1000; // 한 번에 보내는 질문 길이
const MAX_TOTAL = 8000; // 대화 전체 길이
const MAX_CONTEXT = 8000; // 내 사업장 숫자 요약 길이

export async function POST(req: Request) {
  if (!isGeminiEnabled()) return new Response("챗봇이 아직 준비되지 않았어요.", { status: 501 });

  let body: { messages?: GeminiTurn[]; page?: string; context?: string };
  try {
    body = await req.json();
  } catch {
    return new Response("잘못된 요청이에요.", { status: 400 });
  }
  const turns = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m.role === "user" || m.role === "model") && typeof m.text === "string" && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: m.text.slice(0, m.role === "user" ? MAX_CHARS : MAX_CHARS * 3) }));
  // Gemini는 사용자 말로 시작하고 끝나야 한다
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") return new Response("질문이 없어요.", { status: 400 });
  let total = turns.reduce((n, t) => n + t.text.length, 0);
  while (total > MAX_TOTAL && turns.length > 1) total -= turns.shift()!.text.length;

  const page = typeof body.page === "string" ? body.page.slice(0, 60) : "";
  // 브라우저가 만든 '내 사업장 숫자' 요약 (이름은 별칭으로 바뀌어 온다. lib/ai/chat-context.ts)
  const context = typeof body.context === "string" ? body.context.slice(0, MAX_CONTEXT) : "";
  const system = [CHAT_SYSTEM_PROMPT, payrollContextPrompt(context), page && `(사용자가 지금 보고 있는 화면 주소: ${page})`]
    .filter(Boolean)
    .join("\n\n");

  try {
    return Response.json({ text: await askGemini({ system, turns }) });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    if (status === 429) return new Response("질문이 많아 잠시 쉬는 중이에요. 1분 뒤에 다시 물어봐 주세요.", { status });
    if (status === 504) return new Response("답이 늦어지고 있어요. 잠시 후 다시 물어봐 주세요.", { status });
    console.error("챗봇 Gemini 오류", err);
    return new Response("답을 받지 못했어요.", { status: 502 });
  }
}
