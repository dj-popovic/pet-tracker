import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { Txt } from './components';
import { space, useColors } from './theme';

/** One choice in a single row that scrolls. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const colors = useColors();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: chosen ? colors.primary : colors.surface,
                borderColor: chosen ? colors.primary : colors.controlBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            <Txt style={{ color: chosen ? colors.onPrimary : colors.text }}>{option.label}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderWidth: 1.5,
    borderRadius: 24,
  },
  pressed: { opacity: 0.7 },
});
