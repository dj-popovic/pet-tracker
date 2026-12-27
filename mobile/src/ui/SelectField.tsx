import type { Option } from '@pet-tracker/domain';
import { Check, ChevronDown, X } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FieldLabel, FieldNote, Txt } from './components';
import { space, useColors } from './theme';

/** More choices than this open in a list of their own. */
const MAX_INLINE = 5;

type SelectProps = {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  required?: boolean;
  /** The labels are long or many: always open them in a list. */
  list?: boolean;
  /** What "" is called. Without it the field cannot be cleared. */
  emptyLabel?: string;
};

export function SelectField(props: SelectProps) {
  const { label, hint, error, required, emptyLabel, options, list = false } = props;
  const all = emptyLabel ? [...options, { value: '', label: emptyLabel }] : options;
  return (
    <View style={styles.field}>
      <FieldLabel label={label} required={required} />
      {!list && all.length <= MAX_INLINE ? (
        <Inline {...props} options={all} />
      ) : (
        <InList {...props} options={all} />
      )}
      <FieldNote hint={hint} error={error} />
    </View>
  );
}

function Inline({ label, value, options, onChange, error }: SelectProps) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map((option) => {
        const chosen = option.value === value;
        const color = chosen ? colors.onPrimary : colors.text;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={`${label}: ${option.label}`}
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: chosen ? colors.primary : colors.surface,
                borderColor: error ? colors.danger : chosen ? colors.primary : colors.controlBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            {chosen && <Check size={18} color={color} />}
            <Txt style={{ color }}>{option.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

function InList({ label, value, options, onChange, error }: SelectProps) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value)?.label ?? 'Izaberite';
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.box,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : colors.controlBorder,
          },
          pressed && styles.pressed,
        ]}
      >
        <Txt style={styles.fill}>{chosen}</Txt>
        <ChevronDown size={24} color={colors.textMuted} />
      </Pressable>
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(false)}
      >
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
          <View style={styles.header}>
            <Txt variant="heading" accessibilityRole="header" style={styles.fill}>
              {label}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Zatvori"
              onPress={() => setOpen(false)}
              style={styles.close}
            >
              <X size={24} color={colors.text} />
            </Pressable>
          </View>
          <FlatList
            data={options}
            keyExtractor={(option) => option.value}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: item.value === value }}
                onPress={() => {
                  onChange(item.value);
                  setOpen(false);
                }}
                style={({ pressed }) => [
                  styles.option,
                  { borderBottomColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Txt style={styles.fill}>{item.label}</Txt>
                {item.value === value && <Check size={24} color={colors.primary} />}
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  fill: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    borderWidth: 1.5,
    borderRadius: 24,
  },
  pressed: { opacity: 0.7 },
  box: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    borderWidth: 1.5,
    borderRadius: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md },
  close: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  option: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    borderBottomWidth: 1,
  },
});
