import type { LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';
import { useColors } from './theme';

/** A round button over the map. */
export function MapButton({
  icon: Icon,
  label,
  active,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  /** For a button that turns something on and off. */
  active?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole={active === undefined ? 'button' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { checked: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: active ? colors.primary : colors.surface,
          borderColor: active ? colors.primary : colors.controlBorder,
        },
        pressed && styles.pressed,
      ]}
    >
      <Icon size={24} color={active ? colors.onPrimary : colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderRadius: 24,
  },
  pressed: { opacity: 0.7 },
});
