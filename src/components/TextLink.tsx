import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';

import { colors, spacing, type } from '@/constants/theme';

/** 카드 안의 파란 글 링크: '자세히 알아보기 ›', '개인정보처리방침 보기 ›'. */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="link"
      accessibilityLabel={label}
    >
      <Text style={styles.label}>{label}</Text>
      <SymbolView name="chevron.right" size={12} tintColor={colors.link} weight="semibold" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.half, alignSelf: 'flex-start' },
  label: { ...type.subhead, fontWeight: '600', color: colors.link },
});
