import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

import { colors, spacing, type } from '@/constants/theme';

/**
 * 웜스타트에 새 업데이트를 내려받는 동안 화면 전체를 가린다. 내려받는 동안 새 작업을 시작하지 않게 터치도 막는다.
 * FullWindowOverlay 에 그려 네이티브 모달(상세·정보 시트) 위에도 보인다.
 */
export function UpdatingOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <FullWindowOverlay>
      <View style={styles.root} accessibilityViewIsModal accessible accessibilityLabel="업데이트 중">
        <ActivityIndicator color={colors.textSub} />
        <Text style={styles.label}>업데이트 중</Text>
      </View>
    </FullWindowOverlay>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.three,
    backgroundColor: colors.bg,
  },
  label: {
    ...type.subhead,
    color: colors.textSub,
  },
});
