import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { findPrivacySection } from '@/constants/privacy';
import { colors, spacing, type } from '@/constants/theme';

/**
 * 개인정보 보호 > '자세히 알아보기' 하프시트(formSheet, 높이 반·전체, 손잡이 — _layout.tsx).
 * ✕ / 섹션 제목 / 세부 내용. 문구는 constants/privacy.ts 의 detail.
 *
 * 구조는 [✕ 줄, ScrollView] 두 개만 둔다(감싸는 View 없음 — 배경색은 _layout 의 contentStyle).
 * react-native-screens 가 시트 높이에 맞춰 ScrollView 크기를 정할 때 "머리 1개 + ScrollView" 만 알아본다.
 * ✕ 줄은 collapsable={false} 로 네이티브 뷰를 꼭 만들게 한다 — 레이아웃만 있는 View 는 Fabric 이 없애서
 * 안의 버튼이 ScrollView 의 형제로 올라와 개수가 늘어난다.
 */
export default function PrivacyDetailSheet() {
  const router = useRouter();
  const { section: id } = useLocalSearchParams<{ section: string }>();
  const section = findPrivacySection(id);

  // 없는 섹션(잘못된 링크)은 개인정보 보호 화면으로 돌려보낸다.
  if (!section) return <Redirect href="/privacy" />;

  return (
    <>
      <View style={styles.closeRow} collapsable={false}>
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
    </>
  );
}

const styles = StyleSheet.create({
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
