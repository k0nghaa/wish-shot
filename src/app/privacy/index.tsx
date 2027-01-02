import { useRouter } from 'expo-router';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/ScreenHeader';
import { TextLink } from '@/components/TextLink';
import { PRIVACY_POLICY_URL, PRIVACY_SCREEN, type PrivacySection } from '@/constants/privacy';
import { colors, radius, spacing, type } from '@/constants/theme';

/**
 * 설정 > 개인정보 보호. 맨 위 요약 카드(방침 링크) + 묶음별 안내 카드.
 * 카드의 '자세히 알아보기 ›'는 하프시트(privacy/[section])로 세부 내용을 연다. 세부 내용이 없는 카드는 링크가 없다.
 * 문구는 constants/privacy.ts(PRIVACY_SCREEN)가 정본이다.
 */
export default function PrivacyScreen() {
  const router = useRouter();

  function openSection(section: PrivacySection) {
    router.push({ pathname: '/privacy/[section]', params: { section: section.id } });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={PRIVACY_SCREEN.title} onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.introTitle}>{PRIVACY_SCREEN.title}</Text>
          <Text style={styles.summary}>{PRIVACY_SCREEN.intro}</Text>
          <TextLink
            label="개인정보처리방침 보기"
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
          />
        </View>

        {PRIVACY_SCREEN.groups.map((group) => (
          <View key={group.label} style={styles.group}>
            <Text style={styles.sectionLabel}>{group.label}</Text>
            {group.sections.map((section) => (
              <View key={section.id} style={styles.card}>
                <Text style={styles.heading}>{section.heading}</Text>
                <Text style={styles.summary}>{section.summary}</Text>
                {section.detail ? (
                  <View style={styles.linkRow}>
                    <TextLink label="자세히 알아보기" onPress={() => openSection(section)} />
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: {
    paddingHorizontal: spacing.three,
    paddingTop: spacing.two,
    paddingBottom: spacing.six,
    gap: spacing.two,
  },
  group: { gap: spacing.two },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSub,
    // 설정 화면 sectionLabel 과 같다(Figma SectionLabel: 위 16 · 아래 4, 카드 사이 gap 8 은 따로).
    marginTop: spacing.three,
    marginBottom: spacing.one,
  },
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: radius.md,
    padding: spacing.three,
    gap: spacing.two,
  },
  introTitle: { ...type.title, color: colors.textMain },
  heading: { ...type.headline, color: colors.textMain },
  summary: { ...type.subhead, color: colors.textMain },
  linkRow: { paddingTop: spacing.one },
});
