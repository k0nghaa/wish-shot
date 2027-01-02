// 구매처 링크 찾기의 결과 판정과 찾기 1건의 흐름(중복 방지·계측). import 없음 — Deno 시험이 그대로 불러온다.
// 화면은 링크가 있는지만 보고, 실패 원인은 계측(purchase_link_result)에만 쓴다.

export type PurchaseLinkKind = 'official' | 'site' | 'search';

/**
 * find-purchase-links Edge Function 이 찾은 판매 링크. 함수가 악성 사이트 목록 대조와 접속 확인을 마친 것이다.
 * - official·site: 웹 검색 결과에 실제로 나온 상품 페이지(브랜드 공식몰 / 그 사이트·몰)
 * - search: 상품 페이지를 못 찾아 넣은 그 몰 검색 결과 링크(mall = 몰 id)
 */
export interface PurchaseLink {
  url: string;
  domain: string;
  kind: PurchaseLinkKind;
  mall?: string;
}

/**
 * 찾기 결과.
 * - timeout: 앱이 건 시간 제한이 지남(서버가 돌려준 504 는 server_error)
 * - network_error: 응답을 받지 못함
 * - rate_limited: 요청 한도 초과(429). 한도 확인 실패(503)는 사용자가 한도를 넘은 것이 아니라 server_error
 * - server_error: 그 밖의 오류 응답, 읽을 수 없는 응답
 */
export type PurchaseLinkResult =
  | 'found'
  | 'not_found'
  | 'timeout'
  | 'network_error'
  | 'rate_limited'
  | 'server_error'
  | 'unauthorized';

export type PurchaseLinkOutcome =
  | { result: 'found'; link: PurchaseLink }
  | { result: Exclude<PurchaseLinkResult, 'found'>; link: null };

const failed = (result: Exclude<PurchaseLinkResult, 'found'>): PurchaseLinkOutcome => ({ result, link: null });

/** 정상 응답(2xx)의 본문 판정. https 주소만 링크로 받는다(함수도 https 만 돌려준다). */
export function judgeResponse(data: unknown): PurchaseLinkOutcome {
  const link = (data as { link?: unknown } | null | undefined)?.link;
  if (link === null) return failed('not_found');
  const url = (link as { url?: unknown } | undefined)?.url;
  if (typeof url !== 'string' || !url.startsWith('https://')) return failed('server_error');
  return { result: 'found', link: link as PurchaseLink };
}

/**
 * supabase-js 함수 호출 오류 판정. 시간 초과와 네트워크 오류는 같은 오류로 오므로 timedOut(앱 타이머가 울렸는지)으로 가른다.
 * 오류 응답을 실제로 받았으면 타이머와 겹쳤어도 그 응답을 따른다.
 */
export function judgeError(error: unknown, timedOut: boolean): PurchaseLinkOutcome {
  const { name, context } = (error ?? {}) as { name?: unknown; context?: { status?: unknown } | null };
  if (name === 'FunctionsHttpError') {
    if (context?.status === 401) return failed('unauthorized');
    if (context?.status === 429) return failed('rate_limited');
    return failed('server_error');
  }
  if (name === 'FunctionsRelayError') return failed('server_error');
  if (timedOut) return failed('timeout');
  if (name === 'SyntaxError') return failed('server_error'); // 본문이 JSON 이 아님
  return failed('network_error');
}

/** 시간 제한을 걸고 함수를 부른 뒤 결과를 판정한다. throw 하지 않는다. onError 는 개발용 로그. */
export async function callWithTimeout(
  invoke: (signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>,
  timeoutMs: number,
  onError?: (error: unknown) => void,
): Promise<PurchaseLinkOutcome> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const { data, error } = await invoke(controller.signal);
    if (!error) return judgeResponse(data);
    onError?.(error);
    return judgeError(error, timedOut);
  } catch (e) {
    onError?.(e);
    return judgeError(e, timedOut);
  } finally {
    clearTimeout(timer);
  }
}

/** purchase_link_result 이벤트의 속성. */
export type PurchaseLinkResultProps = {
  search_id: string;
  result: PurchaseLinkResult;
  kind?: PurchaseLinkKind;
  channel: 'domain' | 'mall' | 'none';
  duration_ms: number;
  saved_before_result: boolean;
};

const KINDS: readonly unknown[] = ['official', 'site', 'search'] satisfies PurchaseLinkKind[];

/** 이벤트 속성을 만든다. 제품명·도메인·몰 이름·URL 은 넣지 않고, kind 는 정해진 세 값일 때만 넣는다. */
export function toResultProps(input: {
  searchId: string;
  outcome: PurchaseLinkOutcome;
  channel: { domain: string } | { mall: string } | null;
  durationMs: number;
  savedBeforeResult: boolean;
}): PurchaseLinkResultProps {
  const { searchId, outcome, channel, durationMs, savedBeforeResult } = input;
  const kind = outcome.link?.kind;
  return {
    search_id: searchId,
    result: outcome.result,
    ...(kind && KINDS.includes(kind) ? { kind } : {}),
    channel: !channel ? 'none' : 'domain' in channel ? 'domain' : 'mall',
    duration_ms: durationMs,
    saved_before_result: savedBeforeResult,
  };
}

/** 진행 중(또는 끝난) 링크 찾기 한 건. promise 는 throw 하지 않는다(실패 = null). */
export interface LinkSearch {
  key: string;
  promise: Promise<PurchaseLink | null>;
}

/** startLinkSearch 가 밖에서 받는 것(훅이 실제 구현을, 시험이 가짜를 넣는다). */
export interface LinkSearchDeps {
  /** 찾기 요청. throw 하지 않아야 한다(findPurchaseLink). */
  find: () => Promise<PurchaseLinkOutcome>;
  /** 이벤트 전송. throw 하지 않아야 한다(analytics 의 capture). */
  capture: {
    (event: 'purchase_link_started', props: { search_id: string }): void;
    (event: 'purchase_link_result', props: PurchaseLinkResultProps): void;
  };
  newId: () => string;
  now: () => number;
  /** 새 찾기를 막을지(저장이 시작된 뒤). */
  isBlocked: () => boolean;
  /** 위시를 저장했는지 — 결과가 온 시점에 읽는다. */
  isSaved: () => boolean;
  onIdError?: (error: unknown) => void;
}

/**
 * 찾기를 시작하고 searches 에 넣는다. 같은 조합(key)이 이미 있거나 막혀 있으면 아무것도 하지 않고 null.
 * 찾기 1건마다 시작·결과 이벤트를 한 번씩 보낸다. search_id 를 만들지 못하면 짝지을 수 없으므로 두 이벤트 모두
 * 보내지 않는다(찾기는 그대로 진행).
 */
export function startLinkSearch(
  searches: Map<string, LinkSearch>,
  key: string,
  channel: { domain: string } | { mall: string } | null,
  deps: LinkSearchDeps,
): LinkSearch | null {
  if (searches.has(key)) return null; // 같은 조합은 다시 부르지 않는다
  if (deps.isBlocked()) return null;

  let searchId: string | null = null;
  try {
    searchId = deps.newId();
  } catch (e) {
    deps.onIdError?.(e);
  }
  const startedAt = deps.now();
  if (searchId !== null) deps.capture('purchase_link_started', { search_id: searchId });

  const promise = deps.find().then((outcome) => {
    if (searchId !== null) {
      const durationMs = deps.now() - startedAt;
      const savedBeforeResult = deps.isSaved();
      deps.capture('purchase_link_result', toResultProps({ searchId, outcome, channel, durationMs, savedBeforeResult }));
    }
    return outcome.link;
  });
  const search: LinkSearch = { key, promise };
  searches.set(key, search);
  return search;
}
