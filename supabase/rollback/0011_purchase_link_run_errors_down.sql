-- =============================================================================
-- 0011_purchase_link_run_errors 되돌리기 — 실행 기록 저장 실패 이유 테이블과 저장 함수 제거
--
-- 순서(사람):
--   1) 이유 저장이 들어가기 전 버전의 find-purchase-links 를 먼저 배포한다.
--      ※ 함수를 그대로 두고 이 파일만 실행해도 사용자 응답과 실행 기록(0010)은 바뀌지 않는다. 다만 실행 기록
--        저장에 실패할 때 이유도 저장하지 못해 purchase_run_error_record_error 로그가 남는다.
--   2) 기록이 필요하면 먼저 내보낸다(테이블을 지우면 복구할 수 없다).
--      select * from ops.purchase_link_run_errors order by id;
--   3) 이 파일 전체를 SQL Editor 에서 실행한다 → 타입 재생성.
--   ※ 되돌린 뒤에는 supabase/tests/purchase_link_runs.sql 의 블록 3·4, §1, §8 이 실행되지 않는다(테이블 없음).
--
-- ops 스키마는 0004(ops.internal_users) 소유라 지우지 않는다.
-- =============================================================================

drop function if exists public.record_purchase_link_run_error(uuid, timestamptz, text);
drop table if exists ops.purchase_link_run_errors;

-- 확인: 아래 두 쿼리 모두 0행이어야 한다.
--   select proname from pg_proc where proname = 'record_purchase_link_run_error';
--   select table_name from information_schema.tables
--    where table_schema = 'ops' and table_name = 'purchase_link_run_errors';
