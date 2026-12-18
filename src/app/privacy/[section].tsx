import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { findPrivacySection } from '@/constants/privacy';
import { colors, spacing, type } from '@/constants/theme';

/**
 * 개인정보 보호 > '자세히 알아보기' 하프시트(formSheet, 높이 반·전체, 손잡이 — _layout.tsx).
 * ✕ / 섹션 제목 / 세부 내용. 문구는 constants/privacy.ts 의 detail.
 */
export default function PrivacyDetailSheet() {
  const router = useRouter();
  const { section: id } = useLocalSearchParams<{ section: string }>();
  const section = findPrivacySection(id);

  // 없는 섹션(잘못된 링크)은 개인정보 보호 화면으로 돌려보낸다.
  if (!section) return <Redirect href="/privacy" />;

  return (
    <View style={styles.root}>
      <View style={styles.closeRow}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="닫기">
          <SymbolView name="xmark" size={22} tintColor={colors.textMain} />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title} accessibilityRole="header">
          {section.heading}
        </Text>
        <Text style={styles.body}>{section.detail}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  // 손잡이(네이티브) 아래에 ✕. Figma: 위 8 + 손잡이 5 + 간격 8.
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.four,
    paddingTop: spacing.two + 5 + spacing.two,
    paddingBottom: spacing.two,
  },
  content: { paddingHorizontal: spacing.four, paddingBottom: spacing.five, gap: spacing.three },
  title: { ...type.title, color: colors.textMain },
  body: { ...type.body, color: colors.textMain },
});
