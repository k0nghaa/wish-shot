-- =============================================================================
-- WishShot — 구매처 링크 찾기 실행 기록(0010)을 저장하지 못한 이유(실패 1건 = 1행)
--
-- 왜: 실행 기록 저장에 실패하면 오류 종류가 Edge Function 로그에만 남고, 그 로그는 1일 뒤 사라진다.
--     한도 카운터와 행 수를 비교하면 누락 건수는 나중에도 알 수 있지만 이유는 알 수 없다. 근거: Linear WIS-59.
--
-- 구성:
--   ops.purchase_link_run_errors               저장 실패 이유(1건 = 1행)
--   public.record_purchase_link_run_error(...) 1행 저장(개발자 호출 여부는 이 함수가 ops.internal_users 로 판정)
--
-- 0007 의 ops.purchase_link_failures 에 넣지 않는 이유: 날짜만 있고 시각·오류 코드 칸이 없으며 사용자 id 가
--   필수다. 또 실패 횟수 조회(claude_usage.sql, purchase_link_baseline.sql)가 모든 사유를 더하므로
--   요청 실패가 아닌 저장 실패가 통계에 섞인다.
--
-- 저장하지 않는 것: 오류 메시지 원문·도메인·사용자 id·제품명·URL. 사용자 id 는 개발자 판정에만 쓰고 버린다.
-- 계정 삭제·보관: 0010 과 같다(계정과 이어지지 않아 지우지 않음, 기간을 정하지 않음).
-- 권한: 0010 과 같다(저장 함수는 service_role 전용, 테이블은 API 비노출 ops 스키마).
--
-- 적용(사람, 대시보드 SQL Editor) 순서: 이 파일 전체 실행 → supabase/tests/purchase_link_runs.sql 블록 3·4
--   → 타입 재생성 → find-purchase-links 배포.
--   함수를 먼저 배포하면 이유 저장이 실패해(함수 없음) 로그에만 남는다(응답은 그대로).
-- 되돌리기: supabase/rollback/0011_purchase_link_run_errors_down.sql
-- =============================================================================

create schema if not exists ops;  -- 0004 에서 만들었다(멱등)

-- -----------------------------------------------------------------------------
-- 1) 테이블
-- -----------------------------------------------------------------------------
create table if not exists ops.purchase_link_run_errors (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),  -- 요청을 받은 시각(0010 의 created_at 과 같은 기준 — 날짜별 누락 수와 맞춰 본다)
  is_internal boolean     not null,                -- 개발자 호출(ops.internal_users)
  error_code  text        not null check (error_code ~ '^[A-Za-z0-9_]{1,40}$')  -- 오류 코드만(점·공백 불가 — 도메인·문장이 들어가지 못하게)
);

comment on table ops.purchase_link_run_errors is
  '구매처 링크 찾기 실행 기록(0010)을 저장하지 못한 이유(1건 = 1행). 오류 코드·요청 시각·개발자 호출 여부만. 0011';

revoke all on ops.purchase_link_run_errors from anon, authenticated, service_role;
alter table ops.purchase_link_run_errors enable row level security;

-- -----------------------------------------------------------------------------
-- 2) 저장 함수: 1행. p_user_id 는 개발자 판정에만 쓰고 저장하지 않는다.
-- -----------------------------------------------------------------------------
create or replace function public.record_purchase_link_run_error(
  p_user_id    uuid,
  p_created_at timestamptz,
  p_error_code text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into ops.purchase_link_run_errors (created_at, is_internal, error_code)
  values (
    coalesce(p_created_at, now()),
    exists (select 1 from ops.internal_users iu where iu.user_id = p_user_id),
    p_error_code
  );
$$;

comment on function public.record_purchase_link_run_error(uuid, timestamptz, text) is
  '구매처 링크 찾기 실행 기록 저장 실패 이유 1행 저장(사용자 id 는 개발자 판정에만 쓰고 저장하지 않음). service_role(Edge Function) 전용';

-- -----------------------------------------------------------------------------
-- 3) 함수 권한: service_role(Edge Function)만(0010 과 같은 방식).
-- -----------------------------------------------------------------------------
revoke all on function public.record_purchase_link_run_error(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.record_purchase_link_run_error(uuid, timestamptz, text) to service_role;
