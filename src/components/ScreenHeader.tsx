import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { colors, spacing } from '@/constants/theme';

/**
 * 스택 화면 위쪽 헤더: ‹ 뒤로(폭 72) / 가운데 제목 / 오른쪽 빈칸(폭 72 — 제목을 가운데에 두려고).
 * 설정·개인정보 보호 화면이 쓴다(Figma ScreenHeader).
 */
export function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="뒤로">
        <Text style={styles.back}>‹ 뒤로</Text>
      </TouchableOpacity>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.three,
    paddingVertical: spacing.two,
  },
  back: { fontSize: 16, color: colors.primary, width: 72 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: colors.textMain, textAlign: 'center' },
  spacer: { width: 72 },
});
