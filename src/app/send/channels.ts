// 발송 관리: 직원마다 알림톡(카톡)·메일로 보낼 수 있는지 판단하는 규칙.
// 직원 매칭 결과(EmployeePay.match)의 연락처와, 열람 비밀번호로 쓸 생년월일(급여대장·임직원 명부)을 보고 판단한다.
import { birthCandidates } from "@/app/p/[id]/verify";
import type { EmployeePay } from "@/types/payroll";

export type Channel = "kakao" | "mail";

export const CHANNEL_LABEL: Record<Channel, string> = { kakao: "알림톡", mail: "메일" };

export type Availability = { ok: true } | { ok: false; reason: string };

/** 자버 직원을 찾았는지. 찾지 못하면 연락처가 없어서 어느 쪽으로도 보낼 수 없다 */
function matchProblem(e: EmployeePay): string | null {
  const m = e.match;
  if (!m || m.status === "not_found") return "자버 직원을 찾지 못했어요";
  if (m.status === "ambiguous") return "같은 이름 후보가 여러 명이에요";
  return null;
}

/** 생년월일을 찾아볼 임직원 명부 */
type Roster = { memberId: string; birthDate?: string }[] | null;

/** 열람 비밀번호로 쓸 생년월일이 있는지. 급여대장 값, 없으면 임직원 명부 값을 쓴다 */
function hasBirth(e: EmployeePay, roster: Roster): boolean {
  return birthCandidates(e.birthDate, roster?.find((r) => r.memberId === e.match?.memberId)?.birthDate).length > 0;
}

const NO_BIRTH = "생년월일이 없어 직원이 명세서를 열 수 없어요";

/** 보낼 수 있는지. 연락처가 있어도 생년월일이 없으면 받은 직원이 열 수 없어서 보내지 않는다 */
export function availability(e: EmployeePay, channel: Channel, roster: Roster): Availability {
  const contact = contactOf(e, channel);
  if (!contact.ok) return contact;
  return hasBirth(e, roster) ? contact : { ok: false, reason: NO_BIRTH };
}

/** 연락처만 봤을 때 이 채널로 보낼 수 있는지 */
function contactOf(e: EmployeePay, channel: Channel): Availability {
  const problem = matchProblem(e);
  if (problem) return { ok: false, reason: problem };
  const m = e.match!;
  if (channel === "kakao") {
    if (!m.phone) return { ok: false, reason: "전화번호가 없어요" };
    if (m.kakaoConsent === false) return { ok: false, reason: "알림톡 수신에 동의하지 않았어요" };
    if (m.kakaoConsent === undefined) return { ok: false, reason: "알림톡 수신동의 정보가 없어요" };
    return { ok: true };
  }
  if (!m.email) return { ok: false, reason: "메일 주소가 없어요 (임직원 관리에서 추가)" };
  return { ok: true };
}

export type Pick = Record<Channel, boolean>;

/** 기본 선택: 알림톡이 되면 알림톡, 안 되면 메일, 둘 다 안 되면 보내지 않는다 */
export function defaultPick(e: EmployeePay, roster: Roster): Pick {
  const kakao = availability(e, "kakao", roster).ok;
  return { kakao, mail: !kakao && availability(e, "mail", roster).ok };
}

/** 받는 곳 표시용. 전화번호·메일은 일부만 보여준다 */
export function maskPhone(p?: string): string {
  if (!p) return "-";
  const d = p.replace(/\D/g, "");
  return d.length >= 8 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : p;
}

export function maskEmail(m?: string): string {
  if (!m) return "-";
  const [id, host] = m.split("@");
  if (!host) return m;
  return `${id.slice(0, 2)}${"*".repeat(Math.max(id.length - 2, 1))}@${host}`;
}

export type UnsentReason = {
  /** 왜 못 보냈는지 (알림톡·메일 각각) */
  reasons: string[];
  /** 담당자가 할 일 안내. 보낼 수 있는 상태면 비어 있다 */
  guide?: string;
  /** 고치러 가는 화면 */
  fixHref?: string;
};

/** 아직 한 곳도 못 보낸 직원의 미발송 사유와 안내 */
export function unsentReason(e: EmployeePay, roster: Roster): UnsentReason {
  const kakao = contactOf(e, "kakao");
  const mail = contactOf(e, "mail");
  const birth = hasBirth(e, roster);
  if (kakao.ok || mail.ok) {
    if (!birth) return { reasons: [NO_BIRTH], guide: "임직원 관리에서 생년월일을 추가해 주세요.", fixHref: "/employees" };
    return { reasons: ["아직 발송하지 않았어요"], guide: "‘발송하기’에서 보낼 곳을 고르고 발송해 주세요.", fixHref: "/send" };
  }
  const problem = matchProblem(e);
  if (problem) {
    return {
      reasons: [problem],
      guide: "임직원 관리에서 이 직원을 등록하거나 이름·생년월일을 확인하면 연락처가 이어져요.",
      fixHref: "/employees",
    };
  }
  const reasons = [`알림톡: ${kakao.reason}`, `메일: ${mail.reason}`, ...(birth ? [] : [NO_BIRTH])];
  const m = e.match!;
  const todo: string[] = [];
  if (!m.phone) todo.push("전화번호");
  if (!m.email) todo.push("메일 주소");
  const guide =
    todo.length > 0
      ? `임직원 관리에서 ${todo.join("·")}를 추가해 주세요.${m.phone && m.kakaoConsent !== true ? " (알림톡은 수신동의도 필요해요)" : ""}`
      : "알림톡 수신동의를 받거나 임직원 관리에서 메일 주소를 추가해 주세요.";
  return { reasons, guide: birth ? guide : `${guide} 생년월일도 있어야 직원이 열 수 있어요.`, fixHref: "/employees" };
}

export type SecretNote = {
  /** true면 생년월일이 없어 직원이 명세서를 열 수 없다 */
  blocked: boolean;
  message: string;
};

/**
 * 이미 보낸 직원에게 열람 비밀번호로 쓸 생년월일(6자리)이 없을 때의 안내. 있으면 null.
 * 보내기 전이면 availability가 막는다.
 */
export function secretNote(e: EmployeePay, roster: Roster): SecretNote | null {
  if (hasBirth(e, roster)) return null;
  return {
    blocked: true,
    message: `${NO_BIRTH}. 임직원 관리에서 생년월일을 추가해 주세요.`,
  };
}
