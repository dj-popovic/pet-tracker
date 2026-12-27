import { CircleAlert, CircleCheck, Eye, EyeOff, type LucideIcon } from 'lucide-react-native';
import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { font, space, useColors } from './theme';

type TxtProps = TextProps & { variant?: 'title' | 'body' | 'label' | 'note' };

/** All text goes through here, so the font and colors stay the same everywhere. */
export function Txt({ variant = 'body', style, ...props }: TxtProps) {
  const colors = useColors();
  const color = variant === 'note' ? colors.textMuted : colors.text;
  const role = variant === 'title' ? 'header' : undefined;
  return <Text accessibilityRole={role} style={[styles[variant], { color }, style]} {...props} />;
}

/** A form page: centered, scrollable at large text sizes, never under the keyboard. */
export function FormScreen({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
          <View style={styles.form}>
            <View style={styles.formHeader}>
              <Icon size={48} color={colors.primary} />
              <Txt variant="title">{title}</Txt>
            </View>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type FieldProps = TextInputProps & {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  hint?: string;
  password?: boolean;
};

export function Field({ label, hint, password = false, ...input }: FieldProps) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <View style={styles.field}>
      <Txt variant="label">{label}</Txt>
      <View
        style={[
          styles.inputBox,
          { backgroundColor: colors.surface, borderColor: colors.controlBorder },
          focused && { borderColor: colors.primary },
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          style={[styles.input, { color: colors.text }]}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={password && !visible}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...input}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Sakrij lozinku' : 'Prikaži lozinku'}
            onPress={() => setVisible(!visible)}
            style={styles.eye}
          >
            <Icon size={24} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
      {hint && <Txt variant="note">{hint}</Txt>}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  busy?: boolean;
  kind?: 'primary' | 'link';
  testID?: string;
};

export function Button({ label, onPress, busy = false, kind = 'primary', testID }: ButtonProps) {
  const colors = useColors();
  const primary = kind === 'primary';
  const color = primary ? colors.onPrimary : colors.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && { backgroundColor: colors.primary },
        (pressed || busy) && styles.pressed,
      ]}
    >
      {busy && <ActivityIndicator color={color} />}
      <Txt variant="label" style={{ color }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'success'; children: string }) {
  const colors = useColors();
  const Icon = kind === 'error' ? CircleAlert : CircleCheck;
  const color = kind === 'error' ? colors.danger : colors.statusInside;
  const backgroundColor = kind === 'error' ? colors.dangerSurface : colors.surface;
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[styles.notice, { backgroundColor, borderColor: color }]}
    >
      <Icon size={24} color={color} />
      <Txt style={[styles.noticeText, { color }]}>{children}</Txt>
    </View>
  );
}

/** Placeholder for a screen of a later phase. */
export function EmptyScreen({
  icon: Icon,
  title,
  phase,
}: {
  icon: LucideIcon;
  title: string;
  phase: number;
}) {
  const colors = useColors();
  return (
    <View style={[styles.empty, { backgroundColor: colors.background }]}>
      <Icon size={48} color={colors.textMuted} />
      <Txt variant="title" style={styles.centered}>
        {title}
      </Txt>
      <Txt style={[styles.centered, { color: colors.textMuted }]}>
        Ovaj ekran stiže u fazi {phase}.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  title: { fontFamily: font.semibold, fontSize: 26, lineHeight: 34 },
  body: { fontFamily: font.regular, fontSize: 17, lineHeight: 25 },
  label: { fontFamily: font.medium, fontSize: 17, lineHeight: 25 },
  note: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  centered: { textAlign: 'center' },
  formPage: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.lg },
  form: { width: '100%', maxWidth: 440, gap: space.md },
  formHeader: { alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  field: { gap: space.xs },
  inputBox: { flexDirection: 'row', borderWidth: 1.5, borderRadius: 12 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingHorizontal: space.md,
    fontFamily: font.regular,
    fontSize: 17,
  },
  eye: { width: 52, alignItems: 'center', justifyContent: 'center' },
  button: {
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  pressed: { opacity: 0.7 },
  notice: {
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderWidth: 1,
    borderRadius: 12,
  },
  noticeText: { flex: 1 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.lg,
  },
});
