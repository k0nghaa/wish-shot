import AsyncStorage from '@react-native-async-storage/async-storage';
import { PostHog } from 'posthog-react-native';
import { AppState } from 'react-native';

import type { PurchaseLinkResultProps } from '@/lib/purchaseLinkResult';
import type { SourceLinkOpenKind } from '@/lib/sourceLinkKind';

/**
 * 계측 — PostHog 캡슐화 모듈. 화면·훅은 이 모듈만 import 한다
 * (supabase 직접 호출 금지와 같은 사상 — `posthog-react-native` 를 직접 부르지 않는다).
 *
 * 불변식:
 * - 콘텐츠 미수집: 속성은 아래 타입의 enum·boolean·수치만. 상품명·가격·URL·OCR 원문 금지.
 *   예외: 링크 찾기 시작·결과 이벤트의 search_id(찾기마다 새로 만드는 임의 ID). 두 이벤트에만 쓰고
 *   wish-shot 서버로 보내거나 다른 곳에 저장하지 않는다.
 * - 키(EXPO_PUBLIC_POSTHOG_KEY) 미설정이면 모든 호출이 no-op — 키 없이 빌드해도 동작 불변.
 * - 수집 실패는 삼킨다(analysisLogs 패턴). 계측이 앱 흐름을 막지 않는다.
 * - __DEV__ 는 기본 옵트아웃(개발 기기 오염 방지). 설정 화면의 개발용 토글로만 켠다.
 */

/** 온보딩 스텝 식별자(캐러셀 장 번호 + 홈 코치마크). */
export type OnboardingStep = 'card_1' | 'card_2' | 'card_3' | 'category_coachmark';

/**
 * 이벤트 택소노미 — 정본은 docs/testing/tracking-plan.md.
 * 이벤트·속성을 늘릴 땐 트래킹 플랜을 먼저 고치고 여기에 반영한다.
 */
export type AnalyticsEventMap = {
  /** 공유 처리기(루트)가 공유 값을 소비한 직후. */
  share_intent_received: { type: 'image' | 'url' };
  /** 등록 화면 마운트. entry=share 는 공유 인텐트 경유(이미지·URL 프리필). */
  register_opened: { entry: 'share' | 'manual' };
  /** 분석 상태머신 종료 전이(analysis_logs 와 동일 enum). */
  analysis_completed: { status: 'parsed' | 'low_confidence' | 'parse_failed' | 'ocr_empty' };
  /** AI가 채운 필드를 사용자가 바꾼 첫 변경(필드당 1회). */
  autofill_edited: { field: 'name' | 'price' | 'brand' | 'category' };
  /** 저장 성공 응답 시(버튼 탭 아님). duration_ms = 등록 화면 마운트→성공. */
  item_saved: { source: 'share' | 'picker' | 'recent_photo'; duration_ms: number; had_analysis: boolean };
  /** 온보딩 각 스텝 표시 시. */
  onboarding_step_viewed: { step: OnboardingStep };
  /** 온보딩 완주/스킵 시. */
  onboarding_finished: { result: 'completed' | 'skipped'; last_step: OnboardingStep };
  /** 링크 찾기 요청을 보내기 직전. 결과 이벤트와 search_id 로 짝짓는다(결과가 없으면 중단). */
  purchase_link_started: { search_id: string };
  /** 링크 찾기가 끝났을 때(찾기 1건에 1회). 제품명·도메인·URL 미수집. */
  purchase_link_result: PurchaseLinkResultProps;
  /** 저장 뒤 링크 붙이기가 성공했을 때(링크가 비어 있던 위시에 붙음). 속성 없음 — 링크·제품명 미수집. */
  link_attached: Record<string, never>;
  /** 위시의 링크를 여는 데 성공했을 때(상세 [링크]·정보 반시트). kind=unknown 은 이 기기에 종류 기록이 없음. URL 미수집. */
  source_link_opened: { kind: SourceLinkOpenKind };
  /** 스낵바 [보기] 또는 알림 목록 행을 눌러 위시 상세로 갈 때. */
  notification_opened: { source: 'snackbar' | 'list' };
  /** 전역 JS 에러. name=에러 클래스명뿐 — 메시지·스택은 콘텐츠 유입 가능성 때문에 미수집. */
  app_error: { name: string; is_fatal: boolean };
  /** 로그인 화면·반시트가 보였을 때. */
  sign_in_viewed: { surface: SignInSurface; entry: SignInEntry };
  /** "로그인 없이 시작"(확인창 뒤 시작)·닫기·반시트 "나중에". */
  sign_in_skipped: { surface: SignInSurface; entry: SignInEntry };
  /** Apple·카카오 로그인 결과. linked = 익명 계정이 그대로 로그인 계정이 됨(목표 지표), new = 새 계정. */
  sign_in_result: {
    provider: 'apple' | 'kakao';
    result: 'linked' | 'new' | 'existing' | 'cancelled' | 'other_provider' | 'error';
  };
  /** 익명 위시 합치기가 끝났을 때. count = 옮긴 위시 수(같은 위시로 합쳐진 것 포함). */
  wishes_merged: { result: 'success' | 'failed'; count: number; attempt: 'first' | 'retry' };
  /** 닉네임 저장 성공. changed_from_suggested = 추천값에서 바꿨는지. 닉네임 자체는 미수집. */
  nickname_saved: { mode: 'signup' | 'edit'; changed_from_suggested: boolean };
  /** 사용자가 고른 로그아웃. */
  signed_out: Record<string, never>;
  /** iPhone 설정에서 Apple 연결이 끊긴 것을 감지해 로그아웃 상태로 바꿨을 때. */
  apple_credential_revoked: Record<string, never>;
  /** 계정 삭제 완료. 탈퇴 사유는 보내지 않는다(DB ops 표에 사용자 id 없이 저장). */
  account_deleted: { account: 'anonymous' | 'apple' | 'kakao'; apple_revoked: boolean };
};

/** 로그인을 권한 곳: 전체 화면(로그인 화면) 또는 반시트. */
export type SignInSurface = 'screen' | 'sheet';

/** 로그인 화면·반시트로 들어온 길. lost = 서버가 익명 세션을 거절함, feature = 로그인 전용 기능 안내. */
export type SignInEntry =
  | 'first_launch'
  | 'share'
  | 'signed_out'
  | 'expired'
  | 'lost'
  | 'settings'
  | 'sheet'
  | 'feature';

export type AnalyticsEvent = keyof AnalyticsEventMap;

let client: PostHog | null = null;
let lastIdentifiedId: string | null = null;

/**
 * 초기화(앱 시작 1회, _layout). 키 미설정이면 클라이언트를 만들지 않는다 → 이후 전부 no-op.
 * 옵션명은 설치된 posthog-react-native@4.x 타입 정의로 확인(dist/posthog-rn.d.ts).
 */
export function initAnalytics(): void {
  if (client) return;
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  try {
    client = new PostHog(key, {
      host: process.env.EXPO_PUBLIC_POSTHOG_HOST || undefined,
      // 선택 peer 의존성(expo-file-system 자동 탐지) 대신 이미 설치된 AsyncStorage 를 명시.
      customStorage: AsyncStorage,
      // 앱 열림/백그라운드/설치 라이프사이클 자동 수집 — 방문 빈도·리텐션.
      captureAppLifecycleEvents: true,
      // 개발 기기 이벤트 오염 방지. 설정의 __DEV__ 토글(optIn)로만 켠다 — 토글 상태는 영속된다.
      defaultOptIn: !__DEV__,
      // 개발 검증 시 이벤트를 즉시 전송해 PostHog Activity 에서 바로 확인.
      flushAt: __DEV__ ? 1 : 20,
      // IP 로 추정한 위치(국가·도시)를 남기지 않는다. 기본값 false 면 서버가 이벤트에 $geoip_* 를 붙인다
      // (이벤트마다 $geoip_disable 을 보냄). PostHog 프로젝트의 GeoIP 변환도 꺼 두었다 — 두 겹.
      disableGeoip: true,
    });
    // 백그라운드 진입 시 큐를 즉시 전송 — iOS 는 백그라운드 직후 앱을 일시정지해 SDK 의 주기 전송
    // (기본 10초)이 돌지 못할 수 있다. "한 번 쓰고 닫는" 사용자의 마지막 이벤트 유실을 줄인다.
    // setTimeout 0: SDK 가 같은 change 이벤트에 붙인 'Application Backgrounded' 캡처 뒤에 실행되게.
    AppState.addEventListener('change', (state) => {
      if (state !== 'background') return;
      setTimeout(() => {
        client?.flush().catch(() => {
          /* 전송 실패는 삼킨다 — 큐는 영속돼 다음 실행 때 재전송 */
        });
      }, 0);
    });
  } catch (e) {
    client = null;
    if (__DEV__) console.warn('[WishShot/analytics] 초기화 실패', e);
  }
}

/** 이벤트 전송. 이벤트명·속성은 AnalyticsEventMap 으로 컴파일 타임 강제. 실패는 삼킨다. */
export function capture<E extends AnalyticsEvent>(event: E, props: AnalyticsEventMap[E]): void {
  try {
    client?.capture(event, props);
  } catch (e) {
    if (__DEV__) console.warn('[WishShot/analytics] capture 실패', event, e);
  }
}

/**
 * Supabase 익명 uid 로 identify(가명 식별자, 추가 개인정보 없음) —
 * PostHog 퍼널과 DB(items·analysis_logs) 지표를 같은 식별자로 조인하기 위함. 같은 uid 재호출은 무시.
 */
export function identifyUser(uid: string): void {
  if (!client || lastIdentifiedId === uid) return;
  try {
    client.identify(uid);
    lastIdentifiedId = uid;
  } catch (e) {
    if (__DEV__) console.warn('[WishShot/analytics] identify 실패', e);
  }
}

/** 로그아웃·계정 삭제 때: 식별자와 저장된 속성을 초기화한다(이벤트 전송 설정은 유지). */
export function resetAnalytics(): void {
  lastIdentifiedId = null;
  try {
    client?.reset();
  } catch (e) {
    if (__DEV__) console.warn('[WishShot/analytics] reset 실패', e);
  }
}

let errorHandlerInstalled = false;

/**
 * 전역 JS 에러 수집 — app_error{name, is_fatal}만. 사용량 지표용 집계이며 크래시 모니터링이 아니다 —
 * 오류 상세·네이티브 크래시는 Sentry(src/lib/monitoring.ts)가 맡는다. 렌더 오류는 RN 이 전역 핸들러를 거치지 않으므로
 * monitoring.ts 의 루트 경계가 켜져 있을 때(Sentry DSN 설정 시)만 여기로 들어온다.
 * 기존 핸들러를 반드시 체이닝해 개발 redbox·기본 크래시 동작을 보존한다.
 */
export function installJsErrorCapture(): void {
  if (errorHandlerInstalled || !client) return;
  errorHandlerInstalled = true;
  const prev = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    try {
      capture('app_error', {
        name: error instanceof Error ? error.name : typeof error,
        is_fatal: isFatal === true,
      });
    } catch {
      /* 수집 실패가 에러 처리를 막지 않는다 */
    }
    prev?.(error, isFatal);
  });
}

/** 클라이언트 생성 여부(키 설정 여부). 설정 화면의 개발용 토글 노출 판단용. */
export function isAnalyticsAvailable(): boolean {
  return client != null;
}

/** 현재 수집 여부(옵트인 상태). 키 미설정이면 false. */
export function isCaptureEnabled(): boolean {
  return client != null && !client.optedOut;
}

/** 수집 켜기/끄기(영속). __DEV__ 계측 검증용 명시적 활성화 수단 — 설정 화면에서만 호출한다. */
export async function setCaptureEnabled(enabled: boolean): Promise<void> {
  if (!client) return;
  try {
    if (enabled) await client.optIn();
    else await client.optOut();
  } catch (e) {
    if (__DEV__) console.warn('[WishShot/analytics] 옵트인/아웃 실패', e);
  }
}
