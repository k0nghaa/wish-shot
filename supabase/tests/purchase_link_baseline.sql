-- =============================================================================
-- 구매처 링크 찾기 기준선 조회 SQL — 읽기만 (로그 보관 0010 이전의 전체 기간)
-- 실행: Supabase 대시보드 SQL Editor 에 블록 단위로 붙여넣어 실행.
-- 보는 것: 출시 이후 링크 찾기 호출 수·저장 대비 호출·실패 사유·저장된 링크 형태.
--   금액·웹 검색 횟수는 여기 없다 — Anthropic Console 에서 모델 claude-haiku-5-5 로 본다.
--   claude_usage.sql 은 최근 30일만 보므로, 이 파일은 같은 기준을 출시일부터 전체 기간으로 본다.
--
-- 블록은 두 묶음이다.
--   [전체] §0·§1 — 전체 하루 카운터(ops.purchase_link_quota_global)는 사용자 구분이 없어
--     개발자 호출과 실제 사용자 호출을 나눌 수 없다. 그래서 저장 수도 나누지 않고 전체로 맞춘다.
--   [대상별] §2~§6 — params.who 를 'users'(실제 사용자) 또는 'internal'(개발자, ops.internal_users)로
--     바꿔 같은 블록을 두 번 실행한다. 계정을 삭제한 사용자의 실패 기록은 nil uuid(00000000-…) 행에
--     합쳐져 있고(0009) 개발자 목록에 없으므로 'users' 쪽에 들어간다.
-- 기간: params.start_day(기본 1.1.0 출시일 2026-11-11, 한국 날짜)부터 오늘까지.
--   함수는 2026-11-09 부터 운영 프로젝트에 배포돼 있었다 — 그 이틀은 개발자 시험 호출이다(§0 에서 확인).
-- 유의:
--   - 카운터는 한도를 통과해 실제로 Claude 를 부른 요청만 센다(한도 거절·입력 오류는 빠짐).
--   - 'link: null'(검색은 했지만 맞는 상품이 없음)은 정상 결과라 실패 기록에 없다.
-- 개인정보: §6 은 위시의 링크를 형태별 개수로만 센다. 주소·도메인은 결과에 나오지 않게 한다.
-- 기록: 2026-12-28 에 실행한 결과(0010 적용 전 기준선)는 노션 「링크 기능」의 '실제 데이터 (SQL)'에 있다.
--   위시 삭제·계정 정리로 원본 행이 바뀌므로 다시 실행하면 그 값과 다를 수 있다(그날의 스냅숏으로 본다).
--   0010 배포(2026-12-30) 이후의 요청 단위 기록은 supabase/tests/purchase_link_runs.sql 로 본다.
-- =============================================================================


-- =============================================================================
-- [전체] 개발자 포함 — 나눌 수 없음
-- =============================================================================

-- -----------------------------------------------------------------------------
-- §0 기간·호출 수
--   avg_calls_per_day 는 호출이 있던 날만이 아니라 전체 날짜로 나눈 값이다.
--   max_calls_in_a_day 로 전체 한도(기본 하루 100)에 닿은 날이 있었는지 본다.
--   요청당 평균 비용 = Console 의 같은 기간 claude-haiku-5-5 금액 ÷ calls_since_release.
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day),
today as (select (now() at time zone 'Asia/Seoul')::date as d)
select
  min(g.day)                                                    as first_counter_day,
  max(g.day)                                                    as last_counter_day,
  coalesce(sum(g.count) filter (where g.day <  p.start_day), 0) as calls_before_release,  -- 개발자 시험
  coalesce(sum(g.count) filter (where g.day >= p.start_day), 0) as calls_since_release,
  t.d - p.start_day + 1                                         as days_since_release,
  count(*) filter (where g.day >= p.start_day)                  as days_with_calls,
  round(coalesce(sum(g.count) filter (where g.day >= p.start_day), 0)::numeric
        / (t.d - p.start_day + 1), 2)                           as avg_calls_per_day,
  coalesce(max(g.count) filter (where g.day >= p.start_day), 0) as max_calls_in_a_day
from ops.purchase_link_quota_global g
cross join params p
cross join today t
group by p.start_day, t.d;

-- -----------------------------------------------------------------------------
-- §1 주별 — 링크 찾기 호출 수 vs 저장 수 (주 = 한국 날짜 기준 월요일 시작, 마지막 행 = 합계)
--   link_calls_per_ai_save : AI 가 채운 저장 1건당 링크 찾기 호출. 1에 가까우면 낭비가 적다.
--     저장하지 않고 닫은 폼·영역 다시 분석·중복 덮어쓰기에서 나간 호출이 많을수록 커진다.
--   AI 가 채운 저장에도 링크 칸이 이미 차 있으면(공유 시트로 받은 링크) 찾기를 부르지 않으므로,
--   이 비율은 낭비를 조금 적게 보이게 한다.
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day),
calls as (
  select date_trunc('week', g.day)::date as week, sum(g.count) as link_calls
  from ops.purchase_link_quota_global g
  cross join params p
  where g.day >= p.start_day
  group by 1
),
saves as (
  select
    date_trunc('week', (l.created_at at time zone 'Asia/Seoul')::date)::date as week,
    count(*)                                                         as saves_analyzed,
    count(*) filter (where l.status in ('parsed', 'low_confidence')) as saves_ai_filled
  from public.analysis_logs l
  cross join params p
  where (l.created_at at time zone 'Asia/Seoul')::date >= p.start_day
  group by 1
),
weeks as (
  select
    coalesce(c.week, s.week)       as week,
    coalesce(c.link_calls, 0)      as link_calls,
    coalesce(s.saves_analyzed, 0)  as saves_analyzed,
    coalesce(s.saves_ai_filled, 0) as saves_ai_filled
  from calls c
  full join saves s on s.week = c.week
)
select
  coalesce(week::text, 'total')                                             as week,
  sum(link_calls)                                                           as link_calls,
  sum(saves_analyzed)                                                       as saves_analyzed,
  sum(saves_ai_filled)                                                      as saves_ai_filled,
  round(sum(link_calls)::numeric / nullif(sum(saves_ai_filled), 0), 2)      as link_calls_per_ai_save
from weeks
group by rollup (week)
order by week is null, week desc;


-- =============================================================================
-- [대상별] params.who 를 'users' → 'internal' 로 바꿔 두 번 실행
-- =============================================================================

-- -----------------------------------------------------------------------------
-- §2 저장 합계 — 출시일부터
--   saves_ai_filled   : AI 가 채운 저장(링크 찾기를 부를 수 있던 저장)
--   saves_image_region: 제품 영역 이미지로 채운 저장
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day, 'internal'::text as who)
select
  p.who,
  count(l.id)                                                         as saves_analyzed,
  count(l.id) filter (where l.status in ('parsed', 'low_confidence')) as saves_ai_filled,
  count(l.id) filter (where l.parsed ->> 'source' = 'image_region')   as saves_image_region
from params p
left join public.analysis_logs l
  on (l.created_at at time zone 'Asia/Seoul')::date >= p.start_day
 and (p.who = 'internal') = exists (select 1 from ops.internal_users iu where iu.user_id = l.user_id)
group by p.who;

-- -----------------------------------------------------------------------------
-- §3 실패 사유 — 출시일부터
--   cost: 그 실패가 요금이 나간 뒤인지(after_llm) Claude 를 부르기 전인지(before_llm).
--     llm_timeout·llm_unreachable·llm_error 는 검색·고르기 어느 단계인지 기록에 없어 unknown 으로 둔다.
--   users: 그 사유를 겪은 사용자 수(계정을 삭제한 사용자의 합쳐진 행은 빼고 센다).
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day, 'users'::text as who)
select
  f.reason,
  case
    when f.reason in ('invalid_json', 'invalid_input', 'input_too_long', 'invalid_domain', 'invalid_mall',
                      'rate_limited_user', 'rate_limited_global', 'quota_unavailable') then 'before_llm'
    when f.reason in ('llm_timeout', 'llm_unreachable', 'llm_error')                    then 'unknown'
    else 'after_llm'
  end                                                                                as cost,
  sum(f.count)                                                                       as failures,
  count(distinct f.user_id)
    filter (where f.user_id <> '00000000-0000-0000-0000-000000000000'::uuid)        as users
from ops.purchase_link_failures f
cross join params p
where f.day >= p.start_day
  and (p.who = 'internal') = exists (select 1 from ops.internal_users iu where iu.user_id = f.user_id)
group by f.reason
order by failures desc;

-- -----------------------------------------------------------------------------
-- §4 주요 실패 사유의 주별 추이 — 출시일부터
--   search_paused : 이어 보내기 상한·시간 부족으로 멈췄고 후보가 0개였던 요청만 기록된다
--                   (후보가 있으면 그대로 진행해 기록되지 않는다 — pause_turn 전체 빈도는 아니다).
--   link_*        : 고른 링크가 안전 확인에서 떨어짐. link_check_unavailable 은 Web Risk 조회 실패.
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day, 'users'::text as who)
select
  date_trunc('week', f.day)::date                                                          as week,
  coalesce(sum(f.count) filter (where f.reason = 'search_paused'), 0)                      as search_paused,
  coalesce(sum(f.count) filter (where f.reason = 'search_error'), 0)                       as search_error,
  coalesce(sum(f.count) filter (where f.reason = 'llm_max_tokens'), 0)                     as llm_max_tokens,
  coalesce(sum(f.count) filter (where f.reason in ('llm_timeout', 'llm_unreachable',
                                                   'llm_error', 'llm_read_error')), 0)     as llm_call_failed,
  coalesce(sum(f.count) filter (where f.reason in ('llm_refusal', 'llm_empty',
                                                   'llm_bad_json')), 0)                    as llm_bad_answer,
  coalesce(sum(f.count) filter (where f.reason = 'link_unsafe'), 0)                        as link_unsafe,
  coalesce(sum(f.count) filter (where f.reason = 'link_check_unavailable'), 0)             as link_check_unavailable,
  coalesce(sum(f.count) filter (where f.reason = 'link_unverified'), 0)                    as link_unverified,
  coalesce(sum(f.count) filter (where f.reason = 'rate_limited_user'), 0)                  as rate_limited_user,
  coalesce(sum(f.count) filter (where f.reason = 'rate_limited_global'), 0)                as rate_limited_global,
  coalesce(sum(f.count) filter (where f.reason = 'quota_unavailable'), 0)                  as quota_unavailable
from ops.purchase_link_failures f
cross join params p
where f.day >= p.start_day
  and (p.who = 'internal') = exists (select 1 from ops.internal_users iu where iu.user_id = f.user_id)
group by 1
order by 1 desc;

-- -----------------------------------------------------------------------------
-- §5 llm_error 의 Anthropic 상태 코드 — 출시일부터
--   429 는 Anthropic 요청 한도, 529 는 과부하, 400 은 요청 형식 문제(코드 수정이 필요할 수 있음).
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day, 'users'::text as who)
select f.llm_status, sum(f.count) as failures, min(f.day) as first_day, max(f.day) as last_day
from ops.purchase_link_failures f
cross join params p
where f.day >= p.start_day
  and f.reason = 'llm_error'
  and (p.who = 'internal') = exists (select 1 from ops.internal_users iu where iu.user_id = f.user_id)
group by f.llm_status
order by failures desc;

-- -----------------------------------------------------------------------------
-- §6 저장된 위시의 링크 형태 — 출시일 이후 저장
--   ai_filled: 그 위시의 분석 기록이 AI 가 채운 저장(parsed·low_confidence)인지 — 링크 찾기를 부를 수 있던 저장.
--   링크 형태는 링크 찾기가 만드는 주소 형식으로 나눈다. 같은 형식을 사용자가 직접 넣었거나
--   공유 시트로 받았을 수도 있어, 자동으로 채운 링크의 정확한 수는 아니다(출처 컬럼이 생기기 전 한계).
--   '4_other_link' 는 사전 몰의 상품 페이지·공식몰·사용자가 넣은 링크가 모두 섞인 값이다.
--   위시를 지우거나 링크를 고치면 그 뒤의 상태만 남는다.
-- -----------------------------------------------------------------------------
with params as (select date '2026-11-11' as start_day, 'users'::text as who),
i as (
  select
    exists (
      select 1 from public.analysis_logs l
      where l.item_id = it.id and l.status in ('parsed', 'low_confidence')
    ) as ai_filled,
    case
      when nullif(btrim(it.source_link), '') is null                                  then '0_empty'
      when it.source_link like 'https://www.coupang.com/np/search?%'                  then '1_coupang_search'
      when it.source_link like 'https://www.musinsa.com/search/goods?%'               then '1_musinsa_search'
      when it.source_link like 'https://www.29cm.co.kr/store/search?%'                then '1_29cm_search'
      when it.source_link like 'https://ohou.se/productions/feed?%'                   then '1_ohou_search'
      when it.source_link like 'https://%/product/search.html?keyword=%'              then '2_cafe24_search'
      when it.source_link like 'https://%/product/detail.html?product_no=%'           then '3_cafe24_product'
      else                                                                                 '4_other_link'
    end as link_shape
  from public.items it
  cross join params p
  where (it.created_at at time zone 'Asia/Seoul')::date >= p.start_day
    and (p.who = 'internal') = exists (select 1 from ops.internal_users iu where iu.user_id = it.user_id)
)
select
  link_shape,
  count(*)                                   as items,
  count(*) filter (where ai_filled)          as items_ai_filled,
  round(100.0 * count(*) / sum(count(*)) over (), 1)                                  as share_pct,
  round(100.0 * count(*) filter (where ai_filled)
        / nullif(sum(count(*) filter (where ai_filled)) over (), 0), 1)                as share_of_ai_filled_pct
from i
group by link_shape
order by link_shape;
