// 직원 문의 공통 규칙: 브라우저(문의 창)와 서버(API)가 같이 쓴다.

/** 문의 내용 최대 글자 수 */
export const MAX_MESSAGE = 500;
/** 명세서 한 장에서 보낼 수 있는 문의 수 (장난이나 실수로 계속 보내는 것 막기) */
export const MAX_INQUIRIES_PER_SLIP = 20;

export type InquiryInput = { items: string[]; message: string };

/** 받은 값을 정리한다. 항목도 내용도 없으면 null */
export function cleanInquiry(items: unknown, message: unknown): InquiryInput | null {
  const list = Array.isArray(items)
    ? [...new Set(items.filter((i): i is string => typeof i === "string").map((i) => i.trim().slice(0, 40)).filter(Boolean))].slice(0, 30)
    : [];
  const text = typeof message === "string" ? message.trim().slice(0, MAX_MESSAGE) : "";
  if (list.length === 0 && !text) return null;
  return { items: list, message: text };
}
