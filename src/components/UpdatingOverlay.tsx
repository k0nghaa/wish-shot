import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

import { RELOAD_SCREEN } from '@/lib/appUpdate';

/**
 * 웜스타트에 새 업데이트를 내려받는 동안 화면 전체를 가린다. 내려받는 동안 새 작업을 시작하지 않게 터치도 막는다.
 * 다시 시작할 때 expo-updates 가 띄우는 화면(RELOAD_SCREEN)과 같은 모양이라, 다시 시작으로 넘어갈 때 바뀌어 보이지 않는다.
 * FullWindowOverlay 에 그려 네이티브 모달 위에도 보인다.
 */
export function UpdatingOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <FullWindowOverlay>
      <View style={styles.root} accessibilityViewIsModal accessible accessibilityLabel="업데이트 중">
        <ActivityIndicator size="small" color={RELOAD_SCREEN.spinnerColor} />
      </View>
    </FullWindowOverlay>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RELOAD_SCREEN.backgroundColor,
  },
});
