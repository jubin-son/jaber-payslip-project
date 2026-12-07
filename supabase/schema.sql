-- 직원에게 보낸 급여명세서 (다른 기기에서 링크로 열기용)
-- Supabase 대시보드 > SQL Editor에 붙여 넣고 Run 한 번이면 된다. 여러 번 실행해도 괜찮다.
create table if not exists public.shared_payslips (
  id text primary key,                          -- 링크에 들어가는 추측하기 어려운 주소
  signature text not null,                      -- 어떤 급여대장 파일에서 만든 명세서인지
  employee_id text not null,                    -- 앱 안 직원 id
  payload jsonb not null,                       -- 명세서 한 장을 그리는 데 필요한 값 (본인 확인 뒤에만 내려준다)
  secret_births text[] not null default '{}',   -- 본인 확인용 생년월일 6자리(예전 8자리 값도 6자리로 맞춰 비교) (브라우저로 내려가지 않는다)
  secret_phone_tails text[] not null default '{}', -- 쓰지 않음(예전 휴대폰 뒤 4자리)
  failed_attempts int not null default 0,       -- 비밀번호를 틀린 횟수. 너무 많으면 잠근다
  created_at timestamptz not null default now(),
  opened_at timestamptz                         -- 직원이 처음 연 시각
);

-- 브라우저용 공개 키(anon)로는 아무것도 읽고 쓸 수 없게 막는다.
-- 앱 서버(Next.js API)만 비밀 키로 접근한다.
alter table public.shared_payslips enable row level security;

-- 앱 서버의 비밀 키(service_role)에 읽기·쓰기 권한을 준다. 새 프로젝트는 자동으로 주지 않는다
grant select, insert, update on public.shared_payslips to service_role;

-- 직원이 명세서를 보다가 담당자(사업주)에게 보낸 문의
create table if not exists public.payslip_inquiries (
  id uuid primary key default gen_random_uuid(),
  share_id text not null references public.shared_payslips(id) on delete cascade, -- 어느 명세서에서 보낸 문의인지
  items text[] not null default '{}',           -- 궁금한 항목 이름 (기본급, 소득세 등)
  message text not null default '',             -- 직원이 쓴 내용
  created_at timestamptz not null default now()
);
create index if not exists payslip_inquiries_share_id_idx on public.payslip_inquiries (share_id);

alter table public.payslip_inquiries enable row level security;
grant select, insert on public.payslip_inquiries to service_role;

-- 사업주 데이터 (기본 관리·임직원 명부·월별 명세서 기록·4대보험 신고 표시 등)
-- 다른 브라우저·기기에서 열어도 같은 내용이 나오게 서버에 둔다. 사업주(가입한 사업장코드) + 항목 이름마다 한 줄.
-- 아직 로그인이 없어서 사업장코드만 알면 읽고 쓸 수 있다(시연용). 로그인을 붙이면 owner를 로그인한 사람으로 바꾼다.
create table if not exists public.owner_data (
  owner text not null,                          -- 로그인한 사업주의 사업장코드 (예: JB-1001)
  key text not null,                            -- 어떤 데이터인지 (예: jaber.archive.v1)
  value jsonb not null,                         -- 브라우저에 있던 값 그대로
  updated_at timestamptz not null default now(),
  primary key (owner, key)
);

alter table public.owner_data enable row level security;
grant select, insert, update, delete on public.owner_data to service_role;
