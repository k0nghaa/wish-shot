-- =============================================================================
-- WishShot — 구매처 링크 찾기 실행 기록(요청 1건 = 1행)
--
-- 왜: 링크 찾기의 결과(찾았는지·링크 종류·검색 횟수·토큰)는 Edge Function 로그에만 남고,
--     Free 플랜은 그 로그를 1일만 보관한다. 실패 기록(0007 purchase_link_failures)은 오류로 끝난
--     요청만 세므로 "검색은 끝났지만 못 찾은" 요청과 소요 시간·비용을 알 수 없다. 개선 전후를
--     비교할 근거를 쌓기 위해, 한도를 통과한 요청마다 결과를 1행씩 남긴다.
--     근거: Obsidian 디자인 독 「링크 찾기 로그 보관」, Linear WIS-57.
--
-- 구성:
--   ops.purchase_link_runs               실행 기록(요청 1건 = 1행)
--   public.record_purchase_link_run(...) 1행 저장(개발자 호출 여부는 이 함수가 ops.internal_users 로 판정)
--
-- 저장하지 않는 것: 사용자 id·제품명·브랜드·전체 URL. 사용자 id 는 개발자 판정에만 쓰고 버린다.
--   도메인(캡처에 보인 판매처, 찾은 링크)은 저장한다 — 개인정보처리방침(2026-12-30 개정)에 적었다.
--   요청 시각을 다른 기록과 대조하면 사용자를 추정할 수 있으므로 익명 데이터로 보지 않는다.
--
-- 계정 삭제: 사용자 id 가 없어 계정과 이어지지 않으므로 지우지 않는다(방침 7절).
-- 보관: 기간을 정하지 않는다. 하루 최대 = 전체 한도(기본 100행). 많이 쌓이면 다시 정한다.
--
-- 권한(중요): 저장 함수는 service_role(Edge Function) 전용. anon·authenticated 에 열면 앱의 공개
--   키로 가짜 기록을 넣을 수 있다. 테이블은 API 비노출 ops 스키마(0004)에 두고 함수로만 쓴다.
--   조회는 대시보드 SQL Editor(postgres)에서 supabase/tests/purchase_link_runs.sql 로 한다.
--
-- 적용(사람, 대시보드 SQL Editor) 순서: 개인정보처리방침 게시 → 이 파일 전체 실행
--   → supabase/tests/purchase_link_runs.sql 블록 1·2 → 타입 재생성 → find-purchase-links 배포.
--   함수를 먼저 배포하면 저장이 실패해(함수 없음) 그동안의 기록이 빠진다(응답은 그대로).
-- 되돌리기: supabase/rollback/0010_purchase_link_runs_down.sql
-- =============================================================================

create schema if not exists ops;  -- 0004 에서 만들었다(멱등)

-- -----------------------------------------------------------------------------
-- 1) 테이블
--    문자열 값의 범위는 check 로 막는다(함수가 잘못된 값을 보내면 저장 실패 → 함수 로그에 오류 종류만).
--    enum 성격이지만 값이 늘 수 있는 칸(종료 사유·확인 결과 등)은 길이만 제한한다.
-- -----------------------------------------------------------------------------
create table if not exists ops.purchase_link_runs (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),          -- 요청을 받은 시각(함수가 보낸 값, 없으면 저장 시각)

  -- 기준
  is_internal   boolean     not null,                        -- 개발자 호출(ops.internal_users) — 조회에서 뺀다
  model         text        not null check (char_length(model) between 1 and 64),
  logic_version smallint    not null check (logic_version >= 1),  -- 찾기 로직·프롬프트를 바꿀 때 올린다(prompt.ts LOGIC_VERSION)

  -- 입력
  channel       text        not null check (channel in ('domain', 'mall', 'none')),  -- 앱이 보낸 입구 채널 종류
  channel_key   text        check (char_length(channel_key) between 1 and 253),      -- 사전의 몰 id, 아니면 캡처에서 읽은 도메인, 채널 없음이면 null
  in_mall_dict  boolean     not null,                        -- 몰 사전에 있는 채널인가
  has_brand     boolean     not null,

  -- 결과
  link_kind     text        not null check (link_kind in ('official', 'site', 'search', 'none')),
  link_domain   text        check (char_length(link_domain) between 1 and 253),      -- 찾은 링크의 도메인(www.·m. 뗌). 없으면 null
  candidates    smallint    not null check (candidates >= 0),
  site_result   text        check (char_length(site_result) between 1 and 40),       -- 카페24 사이트 검색: cafe24_N·cafe24_none·not_cafe24·risk_*·site_budget·접속 실패 사유. 시도 안 함이면 null
  pick_result   text        check (char_length(pick_result) between 1 and 40),       -- 고르기: 'N/official'·'N/site'·'null'·'invalid'·'empty'·'bad_json'. 고르기를 안 했으면 null
  search_stop   text        check (char_length(search_stop) between 1 and 40),       -- 검색 종료 사유(end_turn·pause_turn·max_tokens·refusal·site·llm_*). 검색 안 함이면 null
  search_paused boolean     not null default false,          -- pause_turn 이어 보내기를 상한·시간 때문에 멈춤
  pick_stop     text        check (char_length(pick_stop) between 1 and 40),         -- 고르기 종료 사유(end_turn·max_tokens·refusal·llm_*). 고르기 안 함이면 null
  tool_errors   text[]      not null default '{}' check (cardinality(tool_errors) <= 20),   -- 웹 검색 도구 오류 코드(max_uses_exceeded 포함)
  verify_steps  text[]      not null default '{}' check (cardinality(verify_steps) <= 5),   -- 안전 확인 결과를 시도한 순서대로(예: {status_404,search_ok_200})
  llm_failure   text        check (char_length(llm_failure) between 1 and 40),       -- Anthropic 호출 실패(llm_timeout 등). 링크로도 못 채우면 응답이 5xx

  -- 비용
  searches      smallint    not null check (searches >= 0),
  in_tokens     integer     not null check (in_tokens >= 0),
  out_tokens    integer     not null check (out_tokens >= 0),

  -- 소요 시간(ms). 그 단계를 실행하지 않았으면 null
  ms_total      integer     not null check (ms_total >= 0),  -- 요청을 받은 때부터 응답 직전까지
  ms_site       integer     check (ms_site >= 0),
  ms_search     integer     check (ms_search >= 0),
  ms_pick       integer     check (ms_pick >= 0),
  ms_verify     integer     check (ms_verify >= 0)           -- 안전 확인(Web Risk + 접속 확인)을 모두 더한 값
);

comment on table ops.purchase_link_runs is
  '구매처 링크 찾기 실행 기록(한도를 통과한 요청 1건 = 1행). 사용자 id·제품명·브랜드·전체 URL 없음. 0010';

create index if not exists purchase_link_runs_created_at_idx on ops.purchase_link_runs (created_at);

revoke all on ops.purchase_link_runs from anon, authenticated, service_role;
alter table ops.purchase_link_runs enable row level security;

-- -----------------------------------------------------------------------------
-- 2) 저장 함수: 실행 기록 1행. p_run 의 키는 테이블 칸 이름과 같다(없는 키는 null·기본값).
--    개발자 호출 여부는 여기서 판정하고, p_user_id 는 저장하지 않는다.
-- -----------------------------------------------------------------------------
create or replace function public.record_purchase_link_run(p_user_id uuid, p_run jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into ops.purchase_link_runs (
    created_at, is_internal, model, logic_version,
    channel, channel_key, in_mall_dict, has_brand,
    link_kind, link_domain, candidates, site_result, pick_result,
    search_stop, search_paused, pick_stop, tool_errors, verify_steps, llm_failure,
    searches, in_tokens, out_tokens,
    ms_total, ms_site, ms_search, ms_pick, ms_verify
  )
  values (
    coalesce((p_run->>'created_at')::timestamptz, now()),
    exists (select 1 from ops.internal_users iu where iu.user_id = p_user_id),
    p_run->>'model',
    (p_run->>'logic_version')::smallint,
    p_run->>'channel',
    p_run->>'channel_key',
    (p_run->>'in_mall_dict')::boolean,
    (p_run->>'has_brand')::boolean,
    p_run->>'link_kind',
    p_run->>'link_domain',
    (p_run->>'candidates')::smallint,
    p_run->>'site_result',
    p_run->>'pick_result',
    p_run->>'search_stop',
    coalesce((p_run->>'search_paused')::boolean, false),
    p_run->>'pick_stop',
    coalesce(array(select jsonb_array_elements_text(p_run->'tool_errors')), '{}'),
    coalesce(array(select jsonb_array_elements_text(p_run->'verify_steps')), '{}'),
    p_run->>'llm_failure',
    (p_run->>'searches')::smallint,
    (p_run->>'in_tokens')::integer,
    (p_run->>'out_tokens')::integer,
    (p_run->>'ms_total')::integer,
    (p_run->>'ms_site')::integer,
    (p_run->>'ms_search')::integer,
    (p_run->>'ms_pick')::integer,
    (p_run->>'ms_verify')::integer
  );
$$;

comment on function public.record_purchase_link_run(uuid, jsonb) is
  '구매처 링크 찾기 실행 기록 1행 저장(사용자 id 는 개발자 판정에만 쓰고 저장하지 않음). service_role(Edge Function) 전용';

-- -----------------------------------------------------------------------------
-- 3) 함수 권한: service_role(Edge Function)만(0007 과 같은 방식).
-- -----------------------------------------------------------------------------
revoke all on function public.record_purchase_link_run(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_purchase_link_run(uuid, jsonb) to service_role;
