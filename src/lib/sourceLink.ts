import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';

import { capture } from '@/lib/analytics';
import { createLinkKindStore, openAndCapture } from '@/lib/sourceLinkKind';

/**
 * 위시별 링크 종류 기록(기기 안, 서버 미전송). 쓰기·지우기는 데이터 레이어(queries/items)가, 전체 정리는 로그아웃·계정 삭제가 한다.
 * 위시 id 로만 찾으므로 익명 위시를 계정으로 옮겨도(id 유지) 남는다.
 */
export const linkKinds = createLinkKindStore(AsyncStorage, (e) => {
  if (__DEV__) console.warn('[WishShot/sourceLink] 링크 종류 기록 실패', e);
});

/** 위시의 링크를 연다(상세 [링크]·정보 반시트). 열지 못하면 throw — 안내는 화면이 한다. */
export function openSourceLink(itemId: string, url: string): Promise<void> {
  return openAndCapture({
    open: () => Linking.openURL(url),
    readKind: () => linkKinds.kindOf(itemId, url),
    capture: (kind) => capture('source_link_opened', { kind }),
  });
}
