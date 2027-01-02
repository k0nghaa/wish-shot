-- =============================================================================
-- 구매처 링크 찾기 실행 기록 검증·조회 SQL (0010_purchase_link_runs, 0011_purchase_link_run_errors)
-- 실행: Supabase 대시보드 SQL Editor 에서 블록별로 실행(사람이 확인).
--   블록 1·2(검증)는 0010 적용 직후, 블록 3·4(검증)는 0011 적용 직후, 함수 배포 전에 한 번.
--   §1~§8(조회)은 기록이 쌓인 뒤 언제든(읽기만). §1·§8 은 0011 을 적용해야 실행된다.
-- 판정: 블록 1·3 은 결과가 주석의 기대값과 같아야 통과. 블록 2·4 는 마지막에 "모든 검사 통과"가 나오면 통과.
-- 흔적: 블록 2·4 는 시험 행을 넣은 뒤 블록 안에서 모든 변경을 되돌린다(남는 것 없음).
-- 조회 블록의 params: start_day(이 날짜부터, 한국 날짜), who('users' = 개발자 제외 · 'internal' · 'all'),
--   ver(로직 버전, null 이면 전부). 블록마다 params 를 따로 고친다.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 블록 1 (권한) — 기대:
--   function 행 → anon false, authenticated false, service_role true
--   table 행    → 전부 false(테이블은 함수로만 쓴다)
-- -----------------------------------------------------------------------------
select 'function' as kind, 'public.record_purchase_link_run(uuid,jsonb)' as obj,
       has_function_privilege('anon',          'public.record_purchase_link_run(uuid,jsonb)', 'EXECUTE') as anon,
       has_function_privilege('authenticated', 'public.record_purchase_link_run(uuid,jsonb)', 'EXECUTE') as authenticated,
       has_function_privilege('service_role',  'public.record_purchase_link_run(uuid,jsonb)', 'EXECUTE') as service_role
union all
select 'table', 'ops.purchase_link_runs',
       has_table_privilege('anon',          'ops.purchase_link_runs', 'SELECT,INSERT,UPDATE,DELETE'),
       has_table_privilege('authenticated', 'ops.purchase_link_runs', 'SELECT,INSERT,UPDATE,DELETE'),
       has_table_privilege('service_role',  'ops.purchase_link_runs', 'SELECT,INSERT,UPDATE,DELETE');

-- -----------------------------------------------------------------------------
-- 블록 2 (동작) — 블록 전체(do ~ 마지막 select)를 한 번에 실행한다.
--   함수는 service_role 로 부른다(Edge Function 과 같은 롤). 가짜 개발자 id 를 internal_users 에
--   넣어 판정을 확인한다. 끝에서 일부러 예외를 던져 모든 변경을 롤백한다(0007 시험과 같은 방식).
-- -----------------------------------------------------------------------------
do $$
declare
  dev      uuid := gen_random_uuid();
  usr      uuid := gen_random_uuid();
  n0       bigint;
  rec      ops.purchase_link_runs;
  failed   boolean;
  outcome  text;
  run      jsonb := jsonb_build_object(
    'created_at', '2026-12-30T01:02:03.456Z', 'model', 'claude-haiku-5-5', 'logic_version', 1,
    'channel', 'mall', 'channel_key', 'coupang', 'in_mall_dict', true, 'has_brand', true,
    'link_kind', 'search', 'link_domain', 'coupang.com', 'candidates', 4,
    'site_result', null, 'pick_result', 'null', 'search_stop', 'end_turn', 'search_paused', false,
    'pick_stop', 'end_turn', 'tool_errors', jsonb_build_array('max_uses_exceeded'),
    'verify_steps', jsonb_build_array('search_ok_200'), 'llm_failure', null,
    'searches', 2, 'in_tokens', 12000, 'out_tokens', 800,
    'ms_total', 9100, 'ms_site', null, 'ms_search', 7000, 'ms_pick', 1500, 'ms_verify', 600);
begin
  begin
    insert into ops.internal_users (user_id) values (dev);
    select count(*) into n0 from ops.purchase_link_runs;

    -- ── 1. 일반 사용자 호출: 1행, 개발자 아님, 값이 그대로 들어간다 ──
    set local role service_role;
    perform public.record_purchase_link_run(usr, run);
    reset role;
    select * into rec from ops.purchase_link_runs order by id desc limit 1;
    assert not rec.is_internal, '1-1: 일반 사용자는 is_internal=false';
    assert rec.created_at = '2026-12-30T01:02:03.456Z'::timestamptz, '1-2: 요청 시각은 함수가 보낸 값';
    assert rec.channel_key = 'coupang' and rec.link_domain = 'coupang.com', '1-3: 채널 키·링크 도메인';
    assert rec.tool_errors = '{max_uses_exceeded}' and rec.verify_steps = '{search_ok_200}', '1-4: 배열 칸';
    assert rec.ms_site is null and rec.ms_search = 7000, '1-5: 실행하지 않은 단계는 null';

    -- ── 2. 개발자 호출: is_internal=true ──
    set local role service_role;
    perform public.record_purchase_link_run(dev, run);
    reset role;
    select * into rec from ops.purchase_link_runs order by id desc limit 1;
    assert rec.is_internal, '2-1: ops.internal_users 의 id 는 is_internal=true';

    -- ── 3. 사용자 id 는 어디에도 저장하지 않는다(칸이 없다) ──
    assert not exists (
      select 1 from information_schema.columns
       where table_schema = 'ops' and table_name = 'purchase_link_runs' and data_type = 'uuid'
    ), '3-1: uuid 칸이 있으면 안 된다';

    -- ── 4. 잘못된 값은 저장하지 않는다(check) ──
    failed := false;
    begin
      set local role service_role;
      perform public.record_purchase_link_run(usr, run || '{"channel": "sns"}');
    exception when check_violation then failed := true;
    end;
    reset role;
    assert failed, '4-1: 채널 값 밖이면 거절';
    failed := false;
    begin
      set local role service_role;
      perform public.record_purchase_link_run(usr, run - 'ms_total');
    exception when not_null_violation then failed := true;
    end;
    reset role;
    assert failed, '4-2: 필수 칸(ms_total)이 없으면 거절';

    -- ── 5. 시각이 없으면 저장 시각 ──
    set local role service_role;
    perform public.record_purchase_link_run(usr, run - 'created_at');
    reset role;
    select * into rec from ops.purchase_link_runs order by id desc limit 1;
    assert rec.created_at = now(), '5-1: created_at 이 없으면 now()';

    assert (select count(*) from ops.purchase_link_runs) = n0 + 3, '6-1: 성공한 호출 3번만 행이 생긴다';

    raise exception using message = 'purchase_link_runs_test_passed';
  exception
    when assert_failure then outcome := sqlerrm;
    when others then outcome := sqlerrm;
  end;

  if outcome is distinct from 'purchase_link_runs_test_passed' then
    raise exception 'purchase_link_runs.sql 블록 2 실패 — %', outcome;
  end if;
end
$$;

select 'purchase_link_runs.sql 블록 2: 모든 검사 통과(시험 데이터는 롤백되어 남지 않음)' as result;


-- -----------------------------------------------------------------------------
-- 블록 3 (0011 권한) — 기대:
--   function 행 → anon false, authenticated false, service_role true
--   table 행    → 전부 false(테이블은 함수로만 쓴다)
-- -----------------------------------------------------------------------------
select 'function' as kind, f.obj,
       has_function_privilege('anon',          f.obj, 'EXECUTE') as anon,
       has_function_privilege('authenticated', f.obj, 'EXECUTE') as authenticated,
       has_function_privilege('service_role',  f.obj, 'EXECUTE') as service_role
from (values ('public.record_purchase_link_run_error(uuid,timestamptz,text)')) as f(obj)
union all
select 'table', t.obj,
       has_table_privilege('anon',          t.obj, 'SELECT,INSERT,UPDATE,DELETE'),
       has_table_privilege('authenticated', t.obj, 'SELECT,INSERT,UPDATE,DELETE'),
       has_table_privilege('service_role',  t.obj, 'SELECT,INSERT,UPDATE,DELETE')
from (values ('ops.purchase_link_run_errors')) as t(obj);

-- -----------------------------------------------------------------------------
-- 블록 4 (0011 동작) — 블록 전체(do ~ 마지막 select)를 한 번에 실행한다. 방식은 블록 2 와 같다.
-- -----------------------------------------------------------------------------
do $$
declare
  dev       uuid := gen_random_uuid();
  usr       uuid := gen_random_uuid();
  n0        bigint;
  runs0     bigint;
  failures0 bigint;
  quota0    bigint;
  rec       ops.purchase_link_run_errors;
  bad       text;
  failed    boolean;
  outcome   text;
begin
  begin
    insert into ops.internal_users (user_id) values (dev);
    select count(*) into n0 from ops.purchase_link_run_errors;
    select count(*) into runs0 from ops.purchase_link_runs;
    select coalesce(sum(count), 0) into failures0 from ops.purchase_link_failures;
    select coalesce(sum(count), 0) into quota0 from ops.purchase_link_quota_global;

    -- ── 1. 일반 사용자 호출: 1행, 오류 코드·요청 시각 그대로, 개발자 아님 ──
    set local role service_role;
    perform public.record_purchase_link_run_error(usr, '2026-12-30T01:02:03.456Z', '23514');
    reset role;
    select * into rec from ops.purchase_link_run_errors order by id desc limit 1;
    assert rec.error_code = '23514' and not rec.is_internal, '1-1: 오류 코드, is_internal=false';
    assert rec.created_at = '2026-12-30T01:02:03.456Z'::timestamptz, '1-2: 요청 시각은 함수가 보낸 값';

    -- ── 2. 개발자 호출 / 시각이 없으면 저장 시각 ──
    set local role service_role;
    perform public.record_purchase_link_run_error(dev, null, 'timeout');
    reset role;
    select * into rec from ops.purchase_link_run_errors order by id desc limit 1;
    assert rec.is_internal, '2-1: ops.internal_users 의 id 는 is_internal=true';
    assert rec.created_at = now(), '2-2: 시각이 없으면 now()';

    -- ── 3. 칸은 번호·시각·개발자 여부·오류 코드뿐이다 ──
    assert (
      select array_agg(column_name::text order by column_name) from information_schema.columns
       where table_schema = 'ops' and table_name = 'purchase_link_run_errors'
    ) = array['created_at', 'error_code', 'id', 'is_internal'], '3-1: 다른 칸이 있으면 안 된다';

    -- ── 4. 코드 형식이 아닌 값(도메인·문장·빈 값·긴 값)은 거절 ──
    foreach bad in array array['example.com', 'violates check constraint', '', repeat('a', 41)] loop
      failed := false;
      begin
        set local role service_role;
        perform public.record_purchase_link_run_error(usr, now(), bad);
      exception when check_violation then failed := true;
      end;
      reset role;
      assert failed, format('4-1: 거절해야 하는 값 "%s"', bad);
    end loop;

    -- ── 5. 실행 기록·실패 횟수·한도 카운터는 그대로다 ──
    assert (select count(*) from ops.purchase_link_run_errors) = n0 + 2, '5-1: 성공한 호출 2번만 행이 생긴다';
    assert (select count(*) from ops.purchase_link_runs) = runs0, '5-2: 실행 기록 행 수 그대로';
    assert (select coalesce(sum(count), 0) from ops.purchase_link_failures) = failures0, '5-3: 실패 횟수 그대로';
    assert (select coalesce(sum(count), 0) from ops.purchase_link_quota_global) = quota0, '5-4: 한도 카운터 그대로';

    raise exception using message = 'purchase_link_run_errors_test_passed';
  exception
    when assert_failure then outcome := sqlerrm;
    when others then outcome := sqlerrm;
  end;

  if outcome is distinct from 'purchase_link_run_errors_test_passed' then
    raise exception 'purchase_link_runs.sql 블록 4 실패 — %', outcome;
  end if;
end
$$;

select 'purchase_link_runs.sql 블록 4: 모든 검사 통과(시험 데이터는 롤백되어 남지 않음)' as result;


-- =============================================================================
-- 조회 (읽기만)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- §1 누락 확인 — 한국 날짜별 한도 카운터(0007, 한도를 통과한 요청 수)와 기록 행 수, 저장 실패 이유(0011).
--   missing 이 0보다 크면 error_codes(오류 코드×건수)에서 이유를 본다. 코드의 뜻은 §8.
--   missing 이 error_rows 보다 크면 이유도 남지 않은 누락이다: 0010·0011 적용·배포 전, DB 연결 끊김, 저장 전 함수 종료.
--   error_rows 가 더 크면 시간 초과로 실패 처리했지만 DB 에는 저장된 경우다(timeout).
--   이런 timeout 과 이유 없는 누락이 같은 날 있으면 missing 과 error_rows 가 같아져, 이유가 모두 남은 것처럼 보일 수 있다.
--   날짜 기준: 기록·이유는 요청 시각, 카운터는 카운터를 올린 시각. 그래서 한국 시간 자정 직전 요청은 누락이 다음 날,
--   이유가 전날로 나뉠 수 있다. 전날 카운터 행이 없으면 그 이유는 여기 나오지 않으므로 §8 도 함께 본다.
--   카운터에는 개발자 호출도 들어 있으므로 여기서는 개발자를 빼지 않는다.
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day),
runs as (
  select (created_at at time zone 'Asia/Seoul')::date as day, count(*) as n
  from ops.purchase_link_runs
  group by 1
),
errors as (
  select day, sum(n) as n, string_agg(error_code || '×' || n, ', ' order by n desc, error_code) as codes
  from (
    select (created_at at time zone 'Asia/Seoul')::date as day, error_code, count(*) as n
    from ops.purchase_link_run_errors
    group by 1, 2
  ) c
  group by day
)
select g.day,
       g.count                       as quota_calls,
       coalesce(r.n, 0)              as run_rows,
       g.count - coalesce(r.n, 0)    as missing,
       coalesce(e.n, 0)              as error_rows,
       e.codes                       as error_codes
from ops.purchase_link_quota_global g
cross join params p
left join runs r   on r.day = g.day
left join errors e on e.day = g.day
where g.day >= p.start_day
order by g.day desc;

-- -----------------------------------------------------------------------------
-- §2 입구 채널별 성공률·소요 시간·요청당 비용.
--   product = 상품 페이지(official·site), search = 몰·사이트 검색 결과 링크, none = 빈칸.
--   cost_usd = 웹 검색 $0.01/회 + Haiku 5.5 입력 $0.10·출력 $0.50 /100만 토큰(요금이 바뀌면 고친다).
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who, null::smallint as ver),
runs as (
  select r.* from ops.purchase_link_runs r, params p
  where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day
    and (p.ver is null or r.logic_version = p.ver)
    and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
),
labeled as (
  select *, channel || case when in_mall_dict then '(사전)' when channel = 'domain' then '(사전 밖)' else '' end as channel_label
  from runs
)
select logic_version,
       channel_label,
       count(*)                                                                   as runs,
       round(100.0 * count(*) filter (where link_kind in ('official', 'site')) / count(*), 1) as product_pct,
       round(100.0 * count(*) filter (where link_kind = 'search') / count(*), 1)              as search_pct,
       round(100.0 * count(*) filter (where link_kind = 'none') / count(*), 1)                as empty_pct,
       percentile_disc(0.5) within group (order by ms_total)                      as p50_ms,
       percentile_disc(0.9) within group (order by ms_total)                      as p90_ms,
       round(avg(searches), 2)                                                    as avg_searches,
       round(avg(searches * 0.01 + in_tokens * 0.10 / 1e6 + out_tokens * 0.50 / 1e6)::numeric, 4) as avg_cost_usd
from labeled
group by rollup (logic_version, channel_label)
order by logic_version nulls last, channel_label nulls last;

-- -----------------------------------------------------------------------------
-- §3 못 찾은 이유(WIS-57 사례 1~4 등). 상품 링크를 넣지 못한 요청을 이유별로 센다.
--   then_search = 그 뒤 몰·사이트 검색 링크로 채운 수, then_empty = 결국 빈칸.
--   1_no_candidates: 검색은 끝났지만 쓸 수 있는 후보 0개
--   2_no_match:      후보는 있지만 AI 가 맞는 상품이 없다고 판단(index null)
--   3_bad_pick:      번호가 범위 밖·형식 오류·빈 응답·잘린 응답
--   4_not_official:  채널 없음인데 고른 후보가 공식 판매처가 아님
--   5_unverified:    상품을 골랐지만 안전 확인(Web Risk·접속)을 통과하지 못함
--   llm_failed·refusal: Anthropic 호출 실패·거절
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who, null::smallint as ver),
runs as (
  select r.* from ops.purchase_link_runs r, params p
  where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day
    and (p.ver is null or r.logic_version = p.ver)
    and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
),
classified as (
  select *,
    case
      when link_kind in ('official', 'site')                         then '0_found_product'
      when search_stop = 'refusal' or pick_stop = 'refusal'          then 'refusal'
      when llm_failure is not null                                   then 'llm_failed'
      when candidates = 0                                            then '1_no_candidates'
      when pick_result = 'null'                                      then '2_no_match'
      when pick_result in ('invalid', 'empty', 'bad_json') or pick_stop = 'max_tokens'
        or (case when pick_result ~ '^\d+/' then split_part(pick_result, '/', 1)::int end) not between 1 and candidates
                                                                     then '3_bad_pick'
      when channel = 'none' and pick_result like '%/site'            then '4_not_official'
      when pick_result ~ '^\d+/'                                     then '5_unverified'
      else 'other'
    end as reason
  from runs
)
select reason,
       count(*)                                         as runs,
       count(*) filter (where link_kind = 'search')     as then_search,
       count(*) filter (where link_kind = 'none')       as then_empty,
       round(100.0 * count(*) / sum(count(*)) over (), 1) as pct
from classified
group by reason
order by reason;

-- -----------------------------------------------------------------------------
-- §4 몰 사전에 없는 판매처(캡처에 보인 도메인) — 요청이 많은데 상품 링크를 못 찾는 곳이 사전 추가 후보.
--   도메인에는 몰이 아닌 사이트도 섞일 수 있어 사람이 확인한 뒤 malls.ts 에 넣는다.
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who)
select r.channel_key                                                         as domain,
       count(*)                                                              as runs,
       count(*) filter (where r.link_kind in ('official', 'site'))           as product,
       count(*) filter (where r.link_kind = 'search')                        as search,
       count(*) filter (where r.site_result like 'cafe24\_%' and r.site_result <> 'cafe24_none') as cafe24_found,
       max(r.created_at)                                                     as last_seen
from ops.purchase_link_runs r, params p
where r.channel = 'domain' and not r.in_mall_dict
  and (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day
  and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by r.channel_key
order by runs desc, domain;

-- -----------------------------------------------------------------------------
-- §5 찾은 링크의 도메인 — 채널별로 어느 사이트로 연결했는지(채널 없음이면 공식몰이 맞는지, 해외몰이 아닌지).
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who)
select r.channel, r.link_kind, r.link_domain, count(*) as runs
from ops.purchase_link_runs r, params p
where r.link_domain is not null
  and (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day
  and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by r.channel, r.link_kind, r.link_domain
order by runs desc, r.channel, r.link_domain;

-- -----------------------------------------------------------------------------
-- §6 단계별 소요 시간(ms) — 실행한 요청만. 앱 시간 초과(90초)에 가까운 요청 수도 본다.
--   near_app_timeout: 전체 85초 이상(서버는 찾았어도 앱이 먼저 끊었을 수 있음 — 서버만으로는 알 수 없다).
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who, null::smallint as ver),
runs as (
  select r.* from ops.purchase_link_runs r, params p
  where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day
    and (p.ver is null or r.logic_version = p.ver)
    and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
),
stages as (
  select 'total' as stage, ms_total as ms from runs
  union all select 'site',   ms_site   from runs where ms_site   is not null
  union all select 'search', ms_search from runs where ms_search is not null
  union all select 'pick',   ms_pick   from runs where ms_pick   is not null
  union all select 'verify', ms_verify from runs where ms_verify is not null
)
select stage,
       count(*)                                              as runs,
       percentile_disc(0.5)  within group (order by ms)      as p50,
       percentile_disc(0.9)  within group (order by ms)      as p90,
       max(ms)                                               as max,
       count(*) filter (where stage = 'total' and ms >= 85000) as near_app_timeout
from stages
group by stage
order by array_position(array['total', 'site', 'search', 'pick', 'verify'], stage);

-- -----------------------------------------------------------------------------
-- §7 검색·고르기·안전 확인의 종료 사유와 도구 오류 — 낭비(pause_turn·상한)와 확인 실패 원인을 본다.
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'users'::text as who)
select 'search_stop' as kind, coalesce(r.search_stop, '(none)') as value, count(*) as runs
from ops.purchase_link_runs r, params p
where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by 2
union all
select 'search_paused', r.search_paused::text, count(*)
from ops.purchase_link_runs r, params p
where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by 2
union all
select 'pick_stop', coalesce(r.pick_stop, '(none)'), count(*)
from ops.purchase_link_runs r, params p
where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by 2
union all
select 'tool_error', e, count(*)
from ops.purchase_link_runs r cross join params p cross join unnest(r.tool_errors) e
where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by 2
union all
select 'verify_step', v, count(*)
from ops.purchase_link_runs r cross join params p cross join unnest(r.verify_steps) v
where (r.created_at at time zone 'Asia/Seoul')::date >= p.start_day and (p.who = 'all' or (p.who = 'internal') = r.is_internal)
group by 2
order by 1, 3 desc;

-- -----------------------------------------------------------------------------
-- §8 저장 실패 이유 — 한국 날짜·오류 코드별 건수(0011). 날짜별 누락 수는 §1 에서 함께 본다.
--   error_code: 23514 등 5자리 = Postgres 오류(23514 값 범위·23502 필수 칸 없음), PGRST* = API 오류(PGRST202 함수 없음),
--     http_N = 코드 없는 HTTP 오류, timeout = 3초 초과, network = 연결 실패, 그 밖 = 예외 이름·unknown.
-- -----------------------------------------------------------------------------
with params as (select date '2026-12-30' as start_day, 'all'::text as who)
select (e.created_at at time zone 'Asia/Seoul')::date as day,
       e.error_code,
       count(*)                                       as errors,
       count(*) filter (where e.is_internal)          as internal_errors,
       min(e.created_at)                              as first_at,
       max(e.created_at)                              as last_at
from ops.purchase_link_run_errors e, params p
where (e.created_at at time zone 'Asia/Seoul')::date >= p.start_day
  and (p.who = 'all' or (p.who = 'internal') = e.is_internal)
group by 1, 2
order by 1 desc, errors desc, e.error_code;
