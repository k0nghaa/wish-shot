# WishShot 트래킹 플랜 (Phase 10)

> **이 문서가 이벤트 택소노미의 정본이다.** 코드(`src/lib/analytics.ts`의 `AnalyticsEventMap`)와 이 문서가 다르면 이 문서를 기준으로 코드를 맞춘다. 이벤트·속성을 늘리려면 먼저 여기에 "답하려는 질문"을 적는다 — **질문 없는 이벤트는 심지 않는다.**

## 1. 테스트 목적·기간·코호트

테스트 기간에 아래 4가지 질문에 숫자로 답한다. 결과는 개선 → OTA 배포 → 전후 비교 루프의 입력이다.

1. **방문 빈도** — 주간 방문일수, DAU/WAU, D1/D7 리텐션
2. **중도 이탈** — ⓐ 퍼널형(담기 시작 후 저장 전 포기) ⓑ 리텐션형(앱을 더 안 쓰게 됨)
3. **공유 시트 비중** — "공유 시트로 담기"가 실제 주 진입 경로인가
4. **AI 자동채움 품질** — 작동률(상태 분포)과 수정률

- **기간**: 테스트 시작 `2026-10-04 19:55 KST`(= `10:55 UTC`, 외부 공지 시점) ~ 종료일 미정(릴리스 전후 비교 루프 지속). Supabase `created_at`은 UTC로 표시되므로 비교 시 시간대에 유의한다.
- **배포 경로**: **실제 앱(App Store) 사용자 + TestFlight 테스터가 같은 production 채널**로 받는다. 익명 인증 특성상 모집 테스터와 오가닉 사용자를 구분할 수 없으므로, **코호트 = "테스트 기간 내 전체 실사용자"** 로 정의한다.
- **코호트 필터(모든 집계 공통)**: `created_at >= 테스트 시작일` + 개발자 uid 제외. 기존 Supabase 데이터(전부 개발자 데이터)는 지우지 않고 이 필터로 거른다 — 기존 데이터의 "현재값"은 지표가 아니라 SQL 드라이런용이다.
- **개발자 uid 제외 목록** (2026-10-17 확정): uid 자체는 git에 두지 않고 **DB `ops.internal_users`**(마이그레이션 `0004`, API 비노출·SQL Editor 전용)에 둔다. `metrics.sql`은 이 테이블을 서브쿼리로 참조한다.
  - 선정 기준: 테스트 시작 전 생성된 uid 17개 중 TestFlight 외부 테스터 1명(09-27 가입, 시작 후 활동 없음)을 뺀 **16개**. 시작 후 활동이 있는 건 현 개발 기기 1개뿐이라 SQL 지표엔 사실상 이 1개만 영향을 주지만, PostHog(앱만 연 세션도 DAU에 잡힘)와 기준을 통일하려고 전부 넣는다. 시작 후 생성된 개발자 uid는 없음(현 기기 uid가 10-02 생성분 그대로).
  - 갱신 규칙: 개발 기기에서 재설치하면 새 uid가 생기므로 `ops.internal_users`에 insert하고 PostHog Person에도 `$internal_or_test_user = true`를 붙인다. 개발용 앱(`WishShot Dev`, 1.0.2~ — 스토어 앱과 별도 익명 계정)은 **DB 쪽만** uid를 `ops.internal_users`에 넣는다(2026-11-05 첫 설치분 반영). **PostHog 쪽은 사람 표시 대신** 프로젝트 내부 사용자 필터에 "`$app_namespace` = `com.k0nghaa.wishshot.dev` 제외" 조건을 한 번 둔다(사람이 설정) — 개발용 앱을 재설치해 uid가 바뀌어도 자동으로 빠진다. 개발용 앱은 `__DEV__`라 기본 옵트아웃이지만, 계측 토글 상태가 앱에 저장돼 켜 둔 채 잊으면 지표에 섞이기 때문이다.
  - 이 "`$app_namespace` ≠ `com.k0nghaa.wishshot.dev`" 조건은 **값이 없는 이벤트(1.0.1 이하)를 남긴다** — 2026-11-06 확인(App namespace Breakdown에서 필터를 켜면 `.dev` 줄만 사라지고 값 없음(None) 줄은 그대로, 10월 1.0.1 기간 수치도 그대로).
- **PostHog 쪽 오염 방지**: `__DEV__` 빌드는 기본 옵트아웃이라 개발 중 이벤트는 대부분 자동 제외된다. production 빌드를 쓰는 개발 기기는 Person 속성 `$internal_or_test_user = true`(BOOLEAN) → 동적 코호트 "Internal / Test users" → 프로젝트 내부 사용자 필터(신규·기존 인사이트 모두 ON)로 제외한다. Person 단위라 identify 전 anon ID 이벤트까지 함께 빠진다. 프로젝트 시간대는 `Asia/Seoul`.

## 2. 이벤트 택소노미 (정본)

명명 규칙: `목적어_동사(과거형)`, snake_case. 속성 값은 전부 아래 enum·boolean·수치만 — **사용자 콘텐츠(사진·OCR 원문·상품명·가격·URL·메모)는 절대 싣지 않는다.** 예외는 `search_id` 하나다: 링크 찾기마다 새로 만드는 임의 ID로, `purchase_link_started`·`purchase_link_result`를 짝짓는 데만 쓰고 wish-shot 서버로 보내거나 다른 곳에 저장하지 않는다.

| 이벤트 | 트리거 시점 | 속성 | 답하는 질문 | 구현 위치 |
|---|---|---|---|---|
| (자동) 앱 열림·세션 | SDK 라이프사이클 자동 수집(`captureAppLifecycleEvents`). 1.0.2부터 `Application Installed`·`Application Updated`도 발생(SDK가 빌드 번호를 `expo-application`에서 읽게 됨 — 그 전엔 빌드 번호가 없어 만들지 못했다) | — | 질문 1 | `src/lib/analytics.ts` 초기화 옵션 |
| `share_intent_received` | 공유 처리기가 공유 값을 소비한 직후(새 공유를 열지 묻는 경우도 포함 — 답과 무관하게 1회) | `type: image \| url` | 질문 3 | `src/components/ShareIntentHandler.tsx`(루트 레이아웃이 그림 — 2026-11 이전엔 카테고리 홈) |
| `register_opened` | 등록 화면 마운트 | `entry: share \| manual` | 질문 2ⓐ·3 | `src/app/register.tsx` |
| `analysis_completed` | 분석 상태머신 종료 전이 시 | `status: parsed \| low_confidence \| parse_failed \| ocr_empty` (analysis_logs와 동일 enum) | 질문 4 | `src/hooks/useAnalysis.ts` |
| `autofill_edited` | AI가 채운 필드를 사용자가 **변경**했을 때, 필드당 1회 | `field: name \| price \| brand \| category` | 질문 4 | `src/app/register.tsx` |
| `item_saved` | 저장 **성공 응답** 시(버튼 탭 아님, 덮어쓰기 포함) | `source: share \| picker \| recent_photo`, `duration_ms`(마운트→성공), `had_analysis: boolean` | 질문 2ⓐ | `src/app/register.tsx` |
| `onboarding_step_viewed` | 온보딩 각 스텝 표시 시 | `step: card_1 \| card_2 \| card_3 \| category_coachmark` | 완주율·이탈 스텝 | `src/components/Onboarding/OnboardingOverlay.tsx` |
| `onboarding_finished` | 완주 또는 스킵 시. 온보딩 중에 공유가 와서 닫히면 보내지 않는다('봤음' 표시도 없어 다음 실행에 다시 뜬다 — 그 세션은 이탈처럼 보인다) | `result: completed \| skipped`, `last_step`(step과 동일 enum) | 이탈 지점 | 〃 |
| `purchase_link_started` | 링크 찾기 요청을 보내기 직전(찾기 1건에 1회) | `search_id` | 링크 찾기를 몇 번 하는가, 결과를 받기 전에 얼마나 중단되는가 | `src/hooks/usePurchaseLinkSearch.ts` |
| `purchase_link_result` | 링크 찾기가 끝났을 때(찾기 1건에 1회) | `search_id`, `result: found \| not_found \| timeout \| network_error \| rate_limited \| server_error \| unauthorized`, `kind: official \| site \| search`(`found`일 때만), `channel: domain \| mall \| none`(캡처에서 판매처를 알아낸 방법), `duration_ms`(요청→결과), `saved_before_result: boolean` — **제품명·도메인·몰 이름·URL 미수집** | 링크를 얼마나 받는가, 못 받은 이유는 무엇인가, 얼마나 걸리는가 | 〃(판정: `src/lib/purchaseLinkResult.ts`) |
| `link_attached` | 저장 뒤 링크 붙이기가 성공했을 때(링크가 비어 있던 위시에 붙음 — `setSourceLinkIfEmpty` 성공) | — | 저장 뒤 붙이기가 얼마나 일어나는가 | `src/app/register.tsx`(`notifyLinkAttached`) |
| `source_link_opened` | 상세의 [링크] 버튼이나 정보 반시트의 링크 행으로 링크를 여는 데 **성공**했을 때 1회(실패하면 보내지 않음) | `kind: official \| site \| search \| manual \| unknown` — **URL·도메인·제품명·위시 ID 미수집** | 저장한 링크를 실제로 여는가, 찾아 준 링크와 직접 넣은 링크 중 어느 쪽을 여는가 | `src/lib/sourceLink.ts`(판정: `src/lib/sourceLinkKind.ts`) |
| `notification_opened` | 스낵바 [보기] 또는 알림 목록 행을 눌러 위시 상세로 갈 때 | `source: snackbar \| list` | 붙인 링크를 사용자가 확인하는가 | `src/app/register.tsx`(스낵바)·`src/app/(tabs)/notifications.tsx`(목록) |
| `app_error` (갈래 F) | 전역 JS 에러 핸들러. 1.0.2부터 Sentry가 켜진 빌드에서는 루트 렌더 오류 경계가 넘긴 렌더 오류도 포함 | `name: string`(에러 클래스명), `is_fatal: boolean` — **메시지·스택 미수집** | 에러 빈도 집계(상세·네이티브 크래시는 Sentry) | `src/lib/analytics.ts`, `src/lib/monitoring.ts`(렌더 오류 경계) |
| `sign_in_viewed` (1.2.0~) | 로그인 화면·반시트가 보였을 때 | `surface: screen \| sheet`, `entry: first_launch \| share \| signed_out \| expired \| lost \| settings \| sheet \| feature` | 어디서 로그인을 권하는가 | `src/components/account/SignInContent.tsx`(로그인 화면 두 경로)·`src/app/account/sign-in-sheet.tsx`(반시트) |
| `sign_in_skipped` (1.2.0~) | "로그인 없이 시작"(확인창 뒤 시작)·닫기·반시트 "나중에" | `surface`, `entry`(위와 같은 enum) | 얼마나 건너뛰는가 | 〃 |
| `sign_in_result` (1.2.0~) | Apple·카카오 로그인 결과 | `provider: apple \| kakao`, `result: linked \| new \| existing \| cancelled \| other_provider \| error` — `linked`(익명 → 로그인, 같은 계정)는 목표 지표라 `new`와 나눈다 | 익명 사용자를 얼마나 계정으로 옮기는가 | `src/lib/queries/account.ts` |
| `wishes_merged` (1.2.0~) | 익명 위시 합치기가 끝났을 때 | `result: success \| failed`, `count`(옮긴 위시 수), `attempt: first \| retry` | 합치기가 얼마나 실패하는가 | 〃 |
| `nickname_saved` (1.2.0~) | 닉네임 저장 성공 | `mode: signup \| edit`, `changed_from_suggested: boolean` — **닉네임 미수집** | 추천 닉네임을 바꾸는가 | 〃 |
| `signed_out` (1.2.0~) | 사용자가 고른 로그아웃 | — | — | 〃 |
| `apple_credential_revoked` (1.2.0~) | iPhone 설정에서 Apple 연결이 끊긴 것을 감지해 로그아웃 상태로 바꿨을 때 | — | — | 〃 |
| `account_deleted` (1.2.0~) | 계정 삭제 완료 | `account: anonymous \| apple \| kakao`, `apple_revoked: boolean` — **탈퇴 사유 미수집**(DB `ops` 표에 사용자 id 없이) | 탈퇴 규모 | 〃 |

### 구현 노트 (코드와 1:1)

- **`register_opened.entry` vs `item_saved.source`**: 마운트 시점엔 인텐트 여부만 알 수 있어 `entry`는 2값(`share` = 공유 인텐트 경유 — 이미지 `imageUri` 또는 URL `sourceLink` 프리필). 사진 출처는 저장 시점에 확정되므로 `source` 3값은 `item_saved`에 싣는다. 공유로 열었다가 picker/최근사진으로 사진을 바꾸면 `source`가 갱신된다.
- **퍼널형 이탈은 파생 계산**: "register_opened 있고 item_saved 없음"을 PostHog 퍼널에서 계산한다. "이탈" 이벤트는 만들지 않는다.
- **`autofill_edited` 중복 방지**: AI가 채운 초기값과 다르게 바꾼 **첫 변경에만** 필드별 1회(화면 세션 내 Set). AI가 채우기 전에 사용자가 먼저 입력한 필드는 "AI가 채운 필드"가 아니므로 발화하지 않는다. `category`는 FR-8 추천이 미리선택된 상태에서 다른 폴더를 고를 때 1회.
- **`analysis_completed` 세부 결정**(상태머신 → 4값 enum 매핑):
  - `filled` 전이 → 신뢰도 임계값(`LOW_CONFIDENCE_THRESHOLD`) 미만이면 `low_confidence`, 아니면 `parsed`.
  - `parse_failed`·`image_parse_failed`(제품 영역 분석 실패) → `parse_failed`로 접는다(앱의 `analysisLogStatus` 매핑과 동일).
  - 제품 영역 지정 시트 **취소** → `ocr_empty`(텍스트 없음 + 이미지 분석 미시도 = E-1 경로).
  - `image_not_ready`(iCloud 사진 미준비)는 **발화하지 않는다** — 분석이 시작되지 못한 회복형 상태로, 4값 enum에 대응하지 않는다.
  - 재시도(reparse·영역 재지정)마다 1회씩 발화한다 — 단위는 "분석 실행"이지 "이미지"가 아니다.
- **`register_opened` 해석 유의**: 첫 실행 온보딩이 여는 등록 폼도 `manual`로 1회 집계된다(설치당 최대 1회). 퍼널 전환율을 읽을 때 감안한다.
- **`onboarding_step_viewed`는 스텝당 1회**(뒤로 스와이프 재노출은 중복 발화하지 않음). 단 `last_step`은 재노출을 반영한다(스킵 시점에 보고 있던 스텝). `completed` = 카드·코치마크를 지나 등록 폼 투어 진입. 등록 폼 위 코치마크 2스텝(RegisterCoachmarkTour)은 계측하지 않는다.
- **`purchase_link_*`의 단위는 "찾기 요청"**: 다시 분석해 제품명·브랜드·판매처가 바뀌면 새 찾기라 시작·결과가 따로 나간다(앞선 찾기가 끝나기 전이면 겹칠 수 있다). 같은 조합은 한 폼에서 한 번만 찾으므로 화면을 다시 그려도 중복되지 않는다. `search_id`를 만들지 못하면 두 이벤트 모두 보내지 않고 찾기는 그대로 진행한다.
- **`purchase_link_result.result` 판정**:
  - `timeout`은 앱이 건 90초가 지난 경우만이다. 서버가 AI 호출 시간 초과로 돌려준 504는 `server_error`다.
  - `rate_limited`는 요청 한도 초과(429)만이다. 한도를 확인하지 못해 거절한 503은 사용자가 한도를 넘은 것이 아니므로 `server_error`다(503만의 횟수는 `ops.purchase_link_failures`의 `quota_unavailable`).
  - 그 밖의 오류 응답, 읽을 수 없는 응답, https가 아닌 링크도 `server_error`다. 응답을 받지 못했으면 `network_error`다.
  - 폼을 닫거나 링크를 직접 입력해도, 저장 뒤 3분이 지나 링크를 붙이지 않아도 요청은 끝까지 가므로 **실제 결과를 그대로** 남긴다. 저장 뒤 실제로 붙었는지는 `link_attached`로 본다.
- **`purchase_link_result`의 시간**: `duration_ms`에는 앱이 백그라운드에서 멈춰 있던 시간도 들어간다(90초를 넘을 수 있다). 소요 시간은 중앙값으로 본다. 백그라운드에서 오래 멈췄다 돌아온 찾기는 `timeout`이나 `network_error`로 남을 수 있으므로, 결과별 비율을 볼 때 `duration_ms`가 90초를 크게 넘는 건은 따로 본다. `saved_before_result`는 저장 성공 응답을 받은 뒤에 결과가 왔으면 참이다.
- **중단된 링크 찾기는 파생 계산**(중단 이벤트는 만들지 않는다): `purchase_link_started`만 있고 같은 `search_id`의 `purchase_link_result`가 없으면 중단이다. 이벤트가 늦게 전송될 수 있어 **시작한 지 이틀이 지난 기록만** 센다. 중단된 찾기는 자동 이벤트 `Application Backgrounded`로 둘로 나눈다.
  - 앱을 벗어난 뒤 중단: 같은 사용자(Person)의 `Application Backgrounded`가 시작 뒤 **약 2분 안**에 있다(찾기가 길어야 90초라 여유를 둔 값). 돌아올 때 OTA가 적용돼 앱이 다시 시작된 경우도 여기에 든다.
  - 앱을 보던 중 중단: 그 이벤트가 없다. 크래시를 의심하되, 백그라운드 이벤트가 전송되지 않은 경우도 섞일 수 있다. 요청 전에 세션을 읽는 단계가 끝나지 않는 경우도 섞일 수 있다 — 90초 타이머가 이 단계는 끊지 못해 결과 이벤트가 나가지 않는다.
  - 시작 이벤트가 기기에 저장되기 전(약 0.1초)에 앱이 종료되면 빠지므로 중단 수는 실제보다 적을 수 있다.
- **링크 찾기의 판단 기준**: 시간 초과·네트워크 오류·중단이 몇 %를 넘으면 개선할지는 **링크 찾기가 100건 이상 쌓인 뒤** 실제 데이터를 보고 정한다.
- **`source_link_opened.kind` 판정**: 링크를 저장할 때 위시별로 종류와 URL을 기기에만 저장하고(`wishshot.linkKind.<위시 id>`, 서버 미전송), 열 때 그 URL이 지금 링크와 같으면 그 종류를 보낸다.
  - `official`·`site`·`search`: 찾은 링크를 그대로 저장했거나 저장 뒤 자동으로 붙인 링크. 값의 뜻은 `purchase_link_result.kind`와 같다.
  - `manual`: 사용자가 직접 넣은 링크(공유로 받은 URL 포함)나 찾은 링크를 고친 것.
  - `unknown`: 기록이 없거나 URL이 다르다. 이 기능 이전에 저장한 위시, 앱 재설치, 로그아웃했다 다시 로그인한 경우, 다른 기기에서 저장·수정한 위시, 계정을 합칠 때 같은 위시의 링크를 서버가 옮겨 채운 경우, 기기 기록을 쓰거나 읽지 못한 경우다. 기능을 내보낸 직후에는 대부분 `unknown`이므로 종류별 비율은 `unknown`을 빼고 본다.
  - 편집 화면에서 링크를 바꾸지 않고 저장하거나, 중복 위시를 덮어쓰면서 기존 링크를 유지하면 기록도 그대로 둔다(`unknown`이던 위시가 `manual`이 되지 않는다).
  - 단위는 "열기"다. 같은 링크를 여러 번 열면 그만큼 나가므로 연 사람 수는 Person 기준으로 본다.
- **identify**: 익명 인증 부트스트랩 완료 후 Supabase 익명 uid로 `identify()` 1회(`_layout.tsx`) — PostHog 퍼널과 DB(`analysis_logs`·`items`) 지표를 같은 식별자로 조인하기 위함. uid는 가명 식별자이며 추가 개인정보를 싣지 않는다.
- **수집 경로 강제**: 화면·훅은 `src/lib/analytics.ts`의 `capture()`만 쓴다(이벤트명·속성 타입 유니언으로 컴파일 타임 강제, `posthog-react-native` 직접 import는 eslint `no-restricted-imports` 오류). 키 미설정 시 전 호출 no-op, 실패는 삼킨다.
- **SDK 자동 속성**(이벤트마다 붙음, `posthog-react-native` 4.78.4 `native-deps.js`): `$device_type`·`$screen_width`·`$screen_height`·`$lib`·`$lib_version`, `expo-device`의 `$device_manufacturer`·`$device_name`(모델명)·`$os_name`·`$os_version`·`$is_emulator`. **1.0.2부터** `expo-application`의 `$app_version`·`$app_build`·`$app_name`·`$app_namespace`, `expo-localization`의 `$locale`·`$timezone`(방침 §1·§4 '언어·시간대 설정'). 1.0.1까지는 앱 버전 속성이 없다.
- **위치·IP**: IP로 추정한 위치(`$geoip_*`)는 남기지 않는다 — PostHog 프로젝트 GeoIP 변환 Paused(2026-11-05) + 1.0.2부터 SDK `disableGeoip: true`. IP는 프로젝트 설정 "Discard client IP data"로 저장하지 않는다(`$ip` 0건 확인). **IP 버리기만으로는 GeoIP가 꺼지지 않는다**(PostHog 문서 — GeoIP가 IP를 버리기 전에 실행).

## 3. 이벤트 없이 나오는 지표 (SQL — `supabase/tests/metrics.sql`)

| 지표 | 계산 방법 |
|---|---|
| 방문 빈도 (질문 1) | PostHog 자동 세션 → 주간 방문일수, DAU/WAU |
| 리텐션형 이탈 (질문 2ⓑ) | PostHog 자동 세션 → D1/D7 리텐션 |
| 퍼널형 이탈 (질문 2ⓐ) | `register_opened` → `item_saved` 퍼널 전환율(파생) |
| 링크 보유율 | `items.source_link` 채움 비율 — metrics.sql §1 |
| AI 정제 성공률·상태 분포 | `analysis_logs.status` 집계 — metrics.sql §2 |
| 필드 수정률(정밀) | `analysis_logs.parsed`(AI 원본) vs `items`(최종 저장값) 조인 비교 — metrics.sql §3. `autofill_edited` 이벤트의 교차 검증용 |
| 카테고리 추천 채택률 (FR-8) | `analysis_logs.parsed->>'suggestedCategory'`(추천 이름) vs `items.category_id`의 최종 카테고리 이름 — metrics.sql §4 |

유의: `analysis_logs`는 **저장 성공 시에만** 기록된다(앱의 `recordAnalysisLog`). 따라서 DB의 상태 분포는 "저장으로 이어진 분석"만 포함 — 저장 전 이탈까지 포함한 전체 분포는 `analysis_completed` 이벤트로 본다(둘을 교차 검증).

## 4. 의도적 보류 (추가 조건이 생기면 그때 심는다)

| 항목 | 추가 조건 |
|---|---|
| `tab_viewed`, 폴더/태그 CRUD, `settings_opened` | 해당 영역에 구체적 질문이 생길 때 (OTA로 추가 가능) |
| 온보딩→활성화 상관 분석 | 하지 않음(자기선택 편향 + 소표본) — 완주율만 본다 |
| 세션 리플레이 | 화면에 사용자 사진이 상시 노출되는 앱 특성상 비권장 |
| A/B 테스트 | 표본상 무의미 — 릴리스 전후 비교로 대체 |
| ~~Sentry(크래시)~~ | **Sentry 도입(1.0.2, Phase 14)** — `src/lib/monitoring.ts`, 오류·크래시만 수집(성능 추적·리플레이 없음). 1.0.1 이하 사용자는 계속 기존 커버리지: JS 에러는 `app_error`, TestFlight 크래시는 App Store Connect 웹, App Store 사용자 크래시(동의 기기분)는 Mac의 Xcode Organizer 열람 |
| Sentry 네트워크 요청 기록(xhr·fetch) | 지금은 필터에서 버리고 방침 §5에도 수집 항목으로 두지 않았다(Expo SDK 57은 `fetch`를 `expo/fetch`로 바꿔 원래 기록되지도 않음). **켜는 조건**: 같은 오류가 반복되는데 Sentry 스택·PostHog 상태값·서버 DB 오류 기록(Phase 15)·Supabase 로그로 원인을 좁히지 못할 때 / Storage 업로드·다운로드나 DB 조회 구간이 의심될 때 / 네트워크를 많이 쓰는 기능(Phase 21 구매처 찾기, Phase 22 로그인) 출시 직후 안정화 기간. **켜는 순서**: 방침 §5·앱 안 고지에 '앱이 보낸 서버 요청의 주소(세부 값 제외)'를 넣어 게시 → `monitoring.ts`의 버리는 목록에서 xhr·fetch·http 제거 + `breadcrumbsIntegration({ fetch: true })`(Expo `fetch`는 XHR을 거치지 않음) → 사진 업로드·다운로드 회귀와 주소의 `?` 뒤·ID 제거 확인 → JS만 바뀌므로 OTA 가능(방침 게시가 먼저) |
| ~~기기 메타데이터 보강~~ | **1.0.2에서 반영(Phase 14)** — `expo-application`·`expo-localization` 설치(`expo-device`는 처음부터 설치돼 있었음). 속성은 §2 구현 노트 'SDK 자동 속성' |

## 5. 프라이버시 체크리스트 (사람 확인란 — 전부 체크 전에는 production 채널 배포 금지)

- [x] App Store Connect **App Privacy 라벨**에 수집 반영 — 사용 데이터(제품 상호 작용)·식별자(사용자 ID, 목적에 분석 추가)·진단(충돌 데이터), 전부 연결됨=예·추적=아니오 (2026-10-03)
- [x] `docs/legal/privacy.html` 개정 초안 검토·확정(§4 국외 이전 — 리전 **미국(US)** 확정, 개정일 기입) 후 공개 반영
- [x] 노션 개인정보 방침 동기화 (현행 privacy.html 전체 미러링 — Phase 6 크롭 예외·지원 이메일 통일 포함)
- [x] 인앱 고지(`src/constants/privacy.ts`)와 방침 내용 일치 재확인
- [x] 과금 차단 확인 — **카드 미등록(Free 플랜)** 유지로 한도 초과 시 수집만 중단되고 과금 자체 불가(향후 카드 등록 시 billing limit 설정 필요). 부가로 "Discard client IP data" 켜서 GeoIP 비활성
  - **정정(2026-11-05)**: IP 버리기만으로는 GeoIP가 꺼지지 않아 그동안 이벤트에 국가·도시가 붙었다(최근 7일 99건 전부). 프로젝트 GeoIP 변환을 Paused로 끄고(15:52 이후 0건 확인) 1.0.2부터 SDK `disableGeoip: true`도 넣었다. 그 전 이벤트·사람 속성의 위치는 남아 있다.
- [x] `.env` + EAS production 환경에 `EXPO_PUBLIC_POSTHOG_KEY`/`EXPO_PUBLIC_POSTHOG_HOST` 등록

**1.0.2(Sentry·언어·시간대) 추가 확인** — 출시 전에 전부 체크한다(지시서 `phase-14` 배포 순서)

- [x] App Store Connect 앱 개인정보에 Sentry 반영 — 진단 > '성능 데이터'·'기타 진단 데이터' 추가(목적 앱 기능, 설치별 무작위 ID라 연결 안 됨, 추적 안 함). '충돌 데이터'는 PostHog `app_error`로 연결됨=예를 유지하고 목적에 앱 기능을 더함(같은 유형은 한 번만 선언되며 하나라도 연결되면 '연결됨'). **정정**: 성능 데이터는 추적을 꺼도 넣는다 — Sentry iOS 기본 '앱 멈춤' 보고가 Apple 정의의 hang rate에 해당(지시서 `phase-14` 결과 기록 Step 8)
- [x] `docs/legal/privacy.html` 개정(§1·§4 언어·시간대, §5 Sentry) 게시 — 심사 제출 전에 PR #33(`docs/privacy-v1.0.2` → `main`)으로 먼저 게시, 개정일 = 게시일 2026-11-06
- [x] 노션 개인정보 방침 동기화(2026-11-06, 11곳 교체)
- [x] 인앱 고지(`src/constants/privacy.ts`)와 방침 내용 일치 재확인(2026-11-06 — 영역 전송, PostHog 언어·시간대, Sentry 수집 항목·최대 90일, 콘텐츠·위치 미수집, IP 미저장)
- [x] Sentry 과금 차단 — 결제 수단 미등록(체험 종료 뒤 무료 Developer 플랜, 한도 초과 이벤트는 버려짐), IP 저장 방지·위치 제거 규칙 설정(2026-11-05)

**1.1.0(링크 찾기·분석 기록·요청 기록) 추가 확인** — 출시 전에 체크했다(지시서 `phase-21` 결과 기록 Step 7)

- [x] App Store Connect 앱 개인정보 반영(2026-11-10) — '기타 사용자 콘텐츠' 목적에 분석 추가(분석 기록을 AI 정확도 개선에도 씀), '제품 상호 작용' 목적에 앱 기능 추가(요청 한도 집계), '기타 진단 데이터'를 연결됨으로 변경(실패 기록이 익명 식별자와 함께 저장됨). 새 유형 없음, 추적 없음
- [x] `docs/legal/privacy.html` 개정(§1 분석 기록·요청 기록, §3 링크 찾기·Google Web Risk·쇼핑몰 사이트 검색어, §7 분석 기록·실패 기록 보관) 게시 — 심사 제출 전에 PR #46(`docs/privacy-v1.1.0` → `main`)으로 먼저 게시, 개정일 = 게시일 2026-11-10
- [x] 노션 개인정보 방침 동기화(2026-11-10, 6곳)
- [x] 인앱 고지(`src/constants/privacy.ts`)와 방침 내용 일치 — 방침 문장을 코드와 대조하고 앱 안 안내를 같은 커밋에서 맞춤(2026-11-09, `phase-21` Step 6). 출시 뒤 재확인(2026-11-15): 어긋남 없음, 방침 §1의 '요청 기록'은 앱 안 안내에는 없음

**1.2.0(Apple·카카오 로그인·계정 삭제) 추가 확인** — 심사 제출 전에 전부 체크한다(지시서 `phase-22` Step 6 '제출용 초안', Step 9)

- [ ] App Store Connect 앱 개인정보 반영 — 연락처 정보 > 이메일 주소 추가(앱 기능, 연결됨, 추적 아님), 사용자 ID 목적에 앱 기능 확인, 닉네임·탈퇴 사유 분류 판단
- [ ] `docs/legal/privacy.html` 개정(§1·§3·§4·§5·§6·§7·§8·§10) 사람 검토·개정일 기입 후 게시 — 카카오 동의 항목 심사에 방침 URL이 필요하면 그 전에
- [ ] 노션 개인정보 방침 동기화
- [ ] 인앱 고지(`src/constants/privacy.ts`)와 방침 일치 재확인 — 로그인 정보·이메일 목적·계정 삭제·통계로 남는 것·탈퇴 사유 3년
- [ ] 로그인 이벤트 8개 실발화 확인(아래 6절 방식, 개발용 앱)

**링크 찾기·링크 열기 이벤트(`purchase_link_*`·`source_link_opened`) 추가 확인** — OTA로 내보내기 전에 전부 체크한다

- [x] `docs/legal/privacy.html` §4 수집 항목에 링크 찾기 결과·링크 열기와 '링크 찾기마다 새로 만드는 무작위 식별자'를 넣어 게시(PR #99 → `main`, 2027-01-02)
- [x] 노션 개인정보 방침 동기화(2027-01-02)
- [x] 인앱 고지(`src/constants/privacy.ts` 사용 통계)와 방침 일치 재확인(2027-01-02, 게시본 §4와 대조 — 링크 찾기 결과·링크 열기·무작위 식별자)
- [ ] App Store Connect 앱 개인정보 확인 — '제품 상호 작용'(목적 분석, 연결됨)이 이미 선언돼 있어 바꿀 유형은 없다고 본다
- [ ] 아래 6절 `purchase_link_*`·`source_link_opened` 실발화 확인

## 6. 실발화 확인 체크리스트 (dev client — 사람 확인)

준비: ① `.env`에 PostHog 키·호스트 기입 후 개발용 앱으로 접속 — PowerShell에서 `$env:APP_VARIANT='development'; npx expo start --dev-client --tunnel --scheme wishshot-dev --clear`(1.0.2부터 개발용 앱은 별도 앱이라 `APP_VARIANT`·`--scheme`이 없으면 공유 시트 사진을 인식하지 못한다. 2026-10-03 확인 때는 `npx expo start --dev-client --tunnel --clear`) ② 설정 → **계측 토글(개발용)** 켬(`__DEV__`는 기본 옵트아웃) ③ PostHog → Activity 열기. `__DEV__`에선 이벤트가 즉시 전송된다(flushAt 1).

※ 2026-10-03 dev client(빌드 6 + Metro)에서 전 항목 확인 완료.

- [x] (자동) `Application Opened` / `Application Became Active` 수신
- [x] identify — Person의 distinct ID가 Supabase 익명 uid와 일치
- [x] `share_intent_received` `type=image`(공유 시트로 스크린샷) / `type=url`(사파리 페이지 공유)
- [x] `register_opened` `entry=share`(공유 경유) / `entry=manual`(온보딩 경유 폼 열림으로 확인 — §2 구현 노트의 알려진 케이스)
- [x] `analysis_completed` — `parsed`·`low_confidence`(텍스트 적은 사진)·`ocr_empty`(영역 시트 취소 = 별도 분석 실행 1회) 모두 확인
- [x] `autofill_edited` — AI가 채운 가격 수정(`field=price`)과 추천 폴더 변경(`field=category`)으로 확인
- [x] `item_saved` — `source`·`duration_ms`·`had_analysis` 속성 확인(저장 성공 시에만 발화)
- [x] `onboarding_step_viewed` `card_1~3`·`category_coachmark` (※ SDK 비동기 초기화로 `Application Opened`가 card_1 뒤에 찍힐 수 있음 — 정상)
- [x] `onboarding_finished` `result=completed`(last_step=category_coachmark) / `result=skipped`
- [ ] `purchase_link_started`·`purchase_link_result` 정상 찾기 — 링크를 찾는 중에 가격·메모를 고치고, 결과가 오기 전에 저장한 뒤 기다림. 시작과 결과가 1회씩, `search_id`가 같고 `result=found`·`kind`·`channel`·`duration_ms`·`saved_before_result=true`. 제품명·도메인·URL이 없는지도 본다(조합이 바뀌거나 겹칠 때의 중복·짝은 `purchase_link_result_test.ts`가 확인)
- [ ] 〃 `result=network_error` — 링크 칸에 '링크 찾는 중…'이 보일 때 비행기 모드를 켬(그 전에 켜면 AI 분석부터 실패해 찾기가 시작되지 않는다). 연결을 되돌린 뒤 이벤트가 도착한다
- [ ] 〃 `result=timeout` — 로컬에서만 `src/lib/queries/purchaseLinks.ts`의 `INVOKE_TIMEOUT_MS`를 `1_000`으로 바꿔 등록(확인 뒤 되돌리고 커밋하지 않는다)
- [ ] 〃 앱을 벗어난 뒤 중단 — 링크를 찾는 중에 홈으로 나간 뒤 앱을 강제 종료. `purchase_link_started`와 `Application Backgrounded`만 있고 같은 `search_id`의 결과가 없음(지표에는 이틀 뒤부터 잡힌다)
- [ ] `link_attached` — 링크를 찾는 중에 저장 → 링크가 붙을 때 1회(속성 없음)
- [ ] `source_link_opened` — 찾은 링크가 든 위시를 상세 [링크]로 열면 `kind`가 `official`·`site`·`search` 중 하나, 링크를 직접 넣은 위시를 정보 반시트에서 열면 `kind=manual`. 각각 1회, URL이 없는지도 본다
- [ ] `notification_opened` `source=snackbar`(스낵바 [보기]) / `source=list`(알림 탭 행)
- [x] `app_error` — 설정 → **테스트 에러 발생(개발용)**: redbox **정상 표시**(핸들러 체이닝 확인) + 이벤트 수신

## 7. 측정 한계

- **OTA 첫 세션 유실**: 계측은 OTA로 배포되므로 v1.0.0 바이너리 설치자의 **첫 세션은 내장 번들(계측 없음)로 동작**한다. 설치 직후 첫 실행 이벤트(온보딩 퍼널, 설치 당일 첫 저장)는 구조적으로 유실되고 두 번째 **콜드 스타트**부터 정상 수집된다(백그라운드 복귀는 해당 없음 — 앱을 완전히 종료하지 않는 사용자는 계속 내장 번들로 남는다). **온보딩·첫 세션 지표는 계측이 내장된 바이너리(1.0.1) 이후 신규 설치자부터 유효**하다.
  - **실측(2026-10-17, 1주차 교차검증)**: App Store 빌드 8(`9e5df21`, 09-22)에는 PostHog가 없다(계측 커밋 10-02). DB 대비 PostHog 커버리지 — 앱 실행 사용자 26 → `Application Opened` 12, 1개 이상 담은 사용자 12 → `item_saved` 6, 담은 수 28 → `analysis_completed` 17. 즉 **약 절반만 관측**되며, 관측되는 쪽은 재실행할 만큼 더 쓴 사용자로 편향된다(퍼널 전환율이 과대 추정됨).
  - **운영 원칙**: 1.0.1 이전 구간은 **건수의 정본 = DB**(`metrics.sql`, items·auth.users), PostHog는 비율·경로 참고용. 온보딩 자체(09-21 커밋)는 빌드 8에 포함돼 첫 실행에서 정상 노출됐고 **이벤트만** 빠졌다.
  - **대응**: 1.0.1 = 현 JS를 내장한 재빌드(네이티브 변경 없음 → OTA 줄기 유지) + 백그라운드 진입 시 `flush()`. 출시일에 PostHog Annotation을 남기고 여기 날짜를 기입한다: **2026-10-20 출시**(Annotation 동일 날짜). 업데이트 공지·설문 재공유는 하지 않았다 — 자연 업데이트로 반영되므로 전환 초기엔 1.0.0·1.0.1 사용자가 섞인다.
  - **flush 검증 방법**: dev client로는 검증하지 않는다 — 1.0.1까지는 모든 프로필이 같은 번들 ID라 설치 시 App Store 앱을 덮어썼고(재설치하면 익명 계정이 새로 생김. 1.0.2부터 개발용 앱은 별도 번들 ID라 덮어쓰지 않는다), `__DEV__`는 `flushAt 1`이라 큐가 쌓이지 않아 백그라운드 flush 상황 자체가 재현되지 않는다. 대신 OTA 전 `tsc`·`lint`·`expo export --platform ios`(production 번들 생성)로 번들 무결성을 확인하고, OTA 후 **개발자의 production 앱**(internal 플래그라 지표 오염 없음)에서 백그라운드 진입 직후 PostHog Activity 도착을 확인한다.
- **1.0.2 출시(2026-11-06, PostHog Annotation 같은 날짜)**: 수동 출시, 단계적 출시 안 함. 자연 업데이트라 한동안 1.0.0~1.0.2 사용자가 섞인다. 1.0.2부터 이벤트에 `$app_version`이 붙어 버전별로 나눠 볼 수 있다(값이 없으면 1.0.1 이하). 1.0.2는 네이티브가 바뀌어 `runtimeVersion`이 달라졌으므로 이후 OTA는 1.0.2 사용자에게만 간다 — OTA 전후 비교에는 1.0.1 이하를 섞지 않는다.
- **1.1.0 출시(2026-11-11, PostHog Annotation 같은 날짜)**: 일반 심사, 승인되면 자동 출시, 단계적 출시 안 함. `link_attached`·`notification_opened`는 1.1.0부터 나온다(1.0.x에는 링크 찾기·알림 탭이 없음). 1.1.0도 `runtimeVersion`이 1.0.2와 달라서 이후 OTA는 1.1.0 사용자에게만 간다. 자연 업데이트라 한동안 1.0.x 사용자가 섞이므로 `$app_version`으로 나눠 본다.
- **전송 지연·유실**: production은 이벤트를 20개 단위로 묶어 전송한다(배터리 절약). 미전송 큐는 로컬에 영속돼 다음 실행 때 전송되지만, 앱 삭제 직전 이벤트는 유실될 수 있다.
- **`app_error`는 JS 에러의 클래스명만** 잡는 집계용이다. 오류 상세와 네이티브 크래시는 **1.0.2부터 Sentry**가 맡는다. RN 0.86은 렌더 오류를 전역 핸들러에 보내지 않는다. 그래서 렌더 오류는 Sentry DSN이 있는 빌드(루트 경계가 켜짐)에서만 `app_error`에 잡히고, 1.0.1 이하에서는 빠져 있었다.
- **개발 기기 미수집(의도)**: `__DEV__` 기본 옵트아웃. production 빌드를 쓰는 개발자 uid는 §1 제외 목록으로 거른다.
- **소표본**: 테스터 수십 명 규모 — A/B·통계적 유의성 주장은 하지 않는다. 퍼널 + 릴리스 전후 비교 + UT 정성 데이터 삼각측량이 분석 프레임이다.
