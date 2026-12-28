import {
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react-native';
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

type TxtProps = TextProps & { variant?: 'title' | 'heading' | 'body' | 'label' | 'note' };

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
  error?: string;
  /** Advice that does not stop saving. */
  warning?: string;
  required?: boolean;
  password?: boolean;
};

export function Field({
  label,
  hint,
  error,
  warning,
  required,
  password = false,
  onBlur,
  ...input
}: FieldProps) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <View style={styles.field}>
      <FieldLabel label={label} required={required} />
      <View
        style={[
          styles.inputBox,
          { backgroundColor: colors.surface, borderColor: colors.controlBorder },
          error !== undefined && { borderColor: colors.danger },
          focused && { borderColor: colors.primary },
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error ?? warning ?? hint}
          style={[styles.input, input.multiline && styles.multiline, { color: colors.text }]}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={password && !visible}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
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
      <FieldNote hint={hint} error={error} warning={warning} />
    </View>
  );
}

export function FieldLabel({ label, required = false }: { label: string; required?: boolean }) {
  return (
    <Txt variant="label">
      {label}
      {required && ' *'}
    </Txt>
  );
}

export function FieldNote({
  hint,
  error,
  warning,
}: {
  hint?: string;
  error?: string;
  warning?: string;
}) {
  const colors = useColors();
  const text = error ?? warning ?? hint;
  if (!text) return null;
  const color = error ? colors.danger : warning ? colors.statusChecking : colors.textMuted;
  return (
    <Txt variant="note" style={{ color }}>
      {text}
    </Txt>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  busy?: boolean;
  kind?: 'primary' | 'secondary' | 'danger' | 'link';
  icon?: LucideIcon;
  /** The one thing people come to the screen for. */
  big?: boolean;
  testID?: string;
};

export function Button({
  label,
  onPress,
  busy = false,
  kind = 'primary',
  icon: Icon,
  big = false,
  testID,
}: ButtonProps) {
  const colors = useColors();
  const color = {
    primary: colors.onPrimary,
    secondary: colors.text,
    danger: colors.danger,
    link: colors.primary,
  }[kind];
  const borderColor = kind === 'danger' ? colors.danger : colors.controlBorder;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        big && styles.big,
        kind === 'primary' && { backgroundColor: colors.primary },
        (kind === 'secondary' || kind === 'danger') && {
          backgroundColor: colors.surface,
          borderWidth: 1.5,
          borderColor,
        },
        (pressed || busy) && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        Icon && <Icon size={big ? 28 : 22} color={color} />
      )}
      <Txt variant={big ? 'heading' : 'label'} style={{ color }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Notice({
  kind,
  children,
}: {
  kind: 'error' | 'success' | 'warning';
  children: string;
}) {
  const colors = useColors();
  const { Icon, color } = {
    error: { Icon: CircleAlert, color: colors.danger },
    success: { Icon: CircleCheck, color: colors.statusInside },
    warning: { Icon: TriangleAlert, color: colors.statusChecking },
  }[kind];
  const backgroundColor = kind === 'error' ? colors.dangerSurface : colors.surface;
  return (
    <View
      accessible
      accessibilityRole={kind === 'warning' ? undefined : 'alert'}
      accessibilityLiveRegion={kind === 'warning' ? 'none' : 'assertive'}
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
  heading: { fontFamily: font.semibold, fontSize: 19, lineHeight: 27 },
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
  multiline: { minHeight: 96, paddingVertical: space.sm + 4, textAlignVertical: 'top' },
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
  big: { minHeight: 68 },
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
