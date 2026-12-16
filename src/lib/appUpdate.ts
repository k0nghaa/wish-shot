import * as Updates from 'expo-updates';

// 스플래시를 붙잡아 두는 최대 시간. 넘기면 기다리지 않고 시작한다.
const LAUNCH_CHECK_TIMEOUT_MS = 3000;

/**
 * 앱을 켤 때(스플래시 유지 중) 새 OTA 업데이트가 있으면 내려받아 바로 적용한다 — 새로 설치한 사람도 첫 실행부터
 * 새 화면을 보게 한다. 사용 중이거나 앞으로 돌아올 때는 다시 시작하지 않는다(작성 중인 내용·계정 작업을 끊지 않게).
 * - 정한 시간 안에 내려받기가 끝나지 않으면 그대로 시작한다. 내려받기는 뒤에서 이어지고 다음 콜드스타트에 적용된다.
 * - 개발용 앱·Expo Go(업데이트 꺼짐)와 __DEV__ 에서는 아무것도 하지 않는다.
 * - 실패는 조용히 넘긴다 — 업데이트가 시작을 막지 않는다.
 */
export async function applyUpdateOnLaunch(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) return;
  const download = (async () => {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return false;
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew;
  })().catch(() => false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), LAUNCH_CHECK_TIMEOUT_MS);
  });
  const ready = await Promise.race([download, timeout]);
  clearTimeout(timer);
  if (!ready) return;
  await Updates.reloadAsync().catch(() => undefined);
}
