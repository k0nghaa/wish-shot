import { useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { downloadNewUpdate, isUpdateEnabled, reloadApp } from '@/lib/appUpdate';
import { isShareIntentUrl } from '@/lib/shareIntent';

/**
 * 백그라운드에 있던 앱이 앞으로 돌아올 때(웜스타트) 새 업데이트가 있으면 내려받아 바로 적용한다.
 * - 백그라운드 → 활성일 때만 확인한다. 제어 센터·Face ID 같은 잠깐의 비활성(inactive)에서는 확인하지 않는다.
 * - isSafe() 가 false 면(작성 중인 폼·계정 흐름·공유 처리 중) 다시 시작하지 않는다. 그때도 내려받기는 해 두어
 *   다음 콜드스타트나 다음 웜스타트에 바로 적용한다. 내려받은 뒤 다시 시작하기 직전에 한 번 더 확인한다.
 * - 백그라운드에 간 뒤 공유 시트 링크가 들어왔으면 다시 시작하지 않는다(받은 공유를 잃지 않게).
 * 돌려주는 값은 '업데이트 중' 화면을 보일지(안전할 때 새 업데이트를 찾은 순간부터 다시 시작하거나 포기할 때까지).
 */
export function useUpdateOnForeground(isSafe: () => boolean): boolean {
  const [updating, setUpdating] = useState(false);
  const isSafeRef = useRef(isSafe);
  useEffect(() => {
    isSafeRef.current = isSafe;
  });

  useEffect(() => {
    if (!isUpdateEnabled()) return;
    let prev = AppState.currentState;
    let running = false;
    let sharedSinceBackground = false;

    const linkSub = Linking.addEventListener('url', ({ url }) => {
      if (isShareIntentUrl(url)) sharedSinceBackground = true;
    });

    const appStateSub = AppState.addEventListener('change', (next) => {
      const fromBackground = prev === 'background' && next === 'active';
      if (next === 'background') sharedSinceBackground = false;
      prev = next;
      if (!fromBackground || running) return;
      running = true;
      void (async () => {
        try {
          const safe = isSafeRef.current();
          const ready = await downloadNewUpdate(safe ? () => setUpdating(true) : undefined);
          if (ready && safe && !sharedSinceBackground && isSafeRef.current()) await reloadApp();
        } finally {
          running = false;
          setUpdating(false);
        }
      })();
    });

    return () => {
      appStateSub.remove();
      linkSub.remove();
    };
  }, []);

  return updating;
}
