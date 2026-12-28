import type { AlarmOut } from '@pet-tracker/api-client';
import {
  ALARM_RESOLUTION,
  ALARM_STATUS,
  ALARM_TYPE,
  formatDateTime,
  formatDuration,
} from '@pet-tracker/domain';
import { useRouter } from 'expo-router';
import { CircleCheck, Siren, UserCheck } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Txt } from './components';
import { PetPicture } from './PetPicture';
import { space, useColors } from './theme';

/** Never only by color. */
export function AlarmState({ alarm, now }: { alarm: AlarmOut; now: number }) {
  const colors = useColors();
  const isClosed = alarm.status === 'RESOLVED';
  const { Icon, color, text } = {
    OPEN: { Icon: Siren, color: colors.danger, text: ALARM_STATUS.OPEN },
    ACKNOWLEDGED: {
      Icon: UserCheck,
      color: colors.statusChecking,
      text: `Preuzeo nalog: ${alarm.acknowledged_by ?? '–'}`,
    },
    RESOLVED: {
      Icon: CircleCheck,
      color: colors.statusInside,
      text: alarm.resolution ? ALARM_RESOLUTION[alarm.resolution] : ALARM_STATUS.RESOLVED,
    },
  }[alarm.status];
  return (
    <>
      <View style={styles.row}>
        <Icon size={18} color={color} style={styles.icon} />
        <Txt variant="label" style={[styles.shrink, { color }]}>
          {text}
        </Txt>
      </View>
      <Txt variant="note">
        {isClosed
          ? formatDateTime(alarm.opened_at)
          : `Traje ${formatDuration(alarm.opened_at, now)}`}
      </Txt>
    </>
  );
}

export function AlarmCard({
  alarm,
  now,
  children,
}: {
  alarm: AlarmOut;
  now: number;
  children?: ReactNode;
}) {
  const colors = useColors();
  const router = useRouter();
  const isOpen = alarm.status === 'OPEN';
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: isOpen ? colors.danger : colors.border },
        isOpen && styles.open,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Otvori alarm: ${alarm.pet_name}, ${ALARM_TYPE[alarm.type]}`}
        onPress={() => router.push(`/alarm/${alarm.id}`)}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
      >
        <PetPicture path={alarm.photo?.thumb_url} size={56} />
        <View style={styles.fill}>
          <Txt variant="heading">{alarm.pet_name}</Txt>
          <Txt>{ALARM_TYPE[alarm.type]}</Txt>
          <AlarmState alarm={alarm} now={now} />
        </View>
      </Pressable>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  icon: { flexShrink: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  card: { padding: space.md, gap: space.sm + 4, borderWidth: 1, borderRadius: 16 },
  open: { borderWidth: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  pressed: { opacity: 0.7 },
});
