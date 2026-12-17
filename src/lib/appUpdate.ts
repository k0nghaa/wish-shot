import * as Updates from 'expo-updates';

import { colorsDark } from '@/constants/theme';

// 새 업데이트가 있는지 확인하는 데 기다리는 최대 시간. 넘기면 없는 것으로 보고 진행한다.
const CHECK_TIMEOUT_MS = 3000;
// 새 업데이트를 찾은 뒤 내려받기를 기다리는 최대 시간. 넘기면 지금 화면으로 진행하고, 내려받기는 뒤에서 이어져
// 다음 콜드스타트(또는 다음에 앞으로 돌아올 때)에 적용된다. 네트워크가 멈췄을 때 앱이 멈춘 것처럼 보이지 않게 한다.
const DOWNLOAD_TIMEOUT_MS = 15000;

/** 업데이트를 쓸 수 있는 빌드인지. 개발용 앱·Expo Go(업데이트 꺼짐)와 __DEV__ 에서는 false. */
export function isUpdateEnabled(): boolean {
  return !__DEV__ && Updates.isEnabled;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * 새 업데이트를 확인하고, 있으면 내려받는다. 정한 시간 안에 새 업데이트를 다 받았으면 true.
 * onFound 는 새 업데이트가 있다고 확인한 순간 부른다(내려받는 동안 화면을 가릴 때). 실패는 false — 업데이트가 앱을 막지 않는다.
 */
export async function downloadNewUpdate(onFound?: () => void): Promise<boolean> {
  if (!isUpdateEnabled()) return false;
  try {
    const check = await withTimeout(Updates.checkForUpdateAsync(), CHECK_TIMEOUT_MS);
    if (check === 'timeout' || !check.isAvailable) return false;
    onFound?.();
    const fetched = await withTimeout(Updates.fetchUpdateAsync(), DOWNLOAD_TIMEOUT_MS);
    return fetched !== 'timeout' && fetched.isNew;
  } catch {
    return false;
  }
}

/**
 * 다시 시작하는 동안 expo-updates 가 띄우는 화면. 스플래시(검정 배경)와 '업데이트 중' 화면(UpdatingOverlay)과 같은
 * 검정 배경 + 가운데 로딩 표시로 맞춰, 내려받기 → 다시 시작 → 스플래시가 흰 화면 없이 이어지게 한다.
 */
export const RELOAD_SCREEN = {
  backgroundColor: colorsDark.bg,
  spinnerColor: colorsDark.textSub,
} as const;

/** 받아 둔 업데이트로 앱을 다시 시작한다. 보던 화면은 초기화된다. */
export async function reloadApp(): Promise<void> {
  await Updates.reloadAsync({
    reloadScreenOptions: {
      backgroundColor: RELOAD_SCREEN.backgroundColor,
      spinner: { enabled: true, color: RELOAD_SCREEN.spinnerColor, size: 'medium' },
    },
  }).catch(() => undefined);
}

/**
 * 앱을 켤 때(스플래시 유지 중) 새 업데이트가 있으면 내려받아 바로 적용한다 — 새로 설치한 사람도 첫 실행부터 새 화면을 본다.
 * 확인은 최대 3초, 새 업데이트를 찾으면 내려받기를 최대 15초 기다린다.
 */
export async function applyUpdateOnLaunch(): Promise<void> {
  if (await downloadNewUpdate()) await reloadApp();
}
