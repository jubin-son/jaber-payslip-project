// 직원 본인 확인. 명세서 링크를 받은 사람이 직원 본인인지 비밀번호로 확인한다.
// 비밀번호는 생년월일 6자리(예: 790126) 하나로 통일했다. 휴대폰 번호는 바뀔 수 있지만 생년월일은 안 바뀌기 때문이다.
// 생년월일은 급여대장 파일에 있으면 그 값, 없으면 임직원 관리 명부(자버 직원연락처)의 값을 쓴다. 여러 개면 어느 쪽이든 맞으면 된다.
// 파일·명부에는 "79.01.26"(6자리)도 있고 "1979-01-26"(8자리)도 있어서, 모두 뒤 6자리(YYMMDD)로 맞춰 비교한다.
// (시연: 확인은 브라우저 안에서 한다. 실제 서비스에서는 서버에서 확인해야 정보가 새지 않는다)

const digits = (s: string) => s.replace(/\D/g, "");

/** 6자리(YYMMDD)로 맞춘다. 8자리(yyyymmdd)는 연도 앞 두 자리를 뗀다. 그 밖의 길이는 null */
const toSix = (d: string): string | null => (d.length === 6 ? d : d.length === 8 ? d.slice(2) : null);

/** 본인 확인에 쓸 수 있는 생년월일(6자리) 목록. 읽을 수 없는 표기나 빈 값은 뺀다 */
export function birthCandidates(...sources: (string | undefined)[]): string[] {
  const list = sources.map((s) => toSix(digits(s ?? ""))).filter((d): d is string => d !== null);
  return [...new Set(list)];
}

/** 입력한 6자리가 생년월일 중 하나와 맞는지. 서버에 예전 8자리로 저장된 값도 6자리로 맞춰 비교한다 */
export function matchesSecret(births: string[], input: string): boolean {
  const d = digits(input);
  return d.length === 6 && births.some((b) => toSix(digits(b)) === d);
}
