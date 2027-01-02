import type { PurchaseChannel } from '@/lib/purchaseChannel';
import { callWithTimeout, type PurchaseLinkOutcome } from '@/lib/purchaseLinkResult';
import { supabase } from '@/lib/supabase';

export type { PurchaseLink, PurchaseLinkOutcome } from '@/lib/purchaseLinkResult';

/**
 * 앱 쪽 호출 시간 제한(ms). 함수의 최악 소요(검색·고르기·링크 확인)가 약 70초라 넉넉히 둔다.
 * supabase-js 의 timeout 옵션은 시간 초과와 네트워크 오류를 구분해 주지 않아 직접 잰다(callWithTimeout).
 */
const INVOKE_TIMEOUT_MS = 90_000;

/**
 * 등록 폼의 링크 찾기. 제품명·브랜드·입구 채널(도메인 또는 몰 id)만 보낸다 — OCR 원문·이미지는 보내지 않는다.
 * 못 찾음·한도 초과·네트워크 오류·시간 초과 등 어떤 실패든 link 가 null(링크 칸을 비워 둔다)이고 원인은 result 에 담는다.
 * throw 하지 않는다.
 */
export function findPurchaseLink(
  productName: string,
  brand: string | null,
  channel: PurchaseChannel,
): Promise<PurchaseLinkOutcome> {
  return callWithTimeout(
    (signal) =>
      supabase.functions.invoke('find-purchase-links', {
        body: { productName, brand, ...(channel ?? {}) },
        signal,
      }),
    INVOKE_TIMEOUT_MS,
    (e) => {
      if (__DEV__) console.warn('[WishShot/purchaseLink] 실패', e instanceof Error ? e.message : e);
    },
  );
}
