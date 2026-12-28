import { errorText, fieldErrors } from '@pet-tracker/api-client';
import {
  formatDate,
  hintOf,
  parseDate,
  type FieldSpec,
  type FormSection,
  type FormValues,
} from '@pet-tracker/domain';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type TextInputProps,
} from 'react-native';
import { useClinics } from '@/queries';
import { Button, Field, Notice } from './components';
import { Card } from './page';
import { SelectField } from './SelectField';
import { space, useColors } from './theme';

/** Draws a form described in `@pet-tracker/domain`. What was typed survives a failed save. */
export function RecordForm({
  form,
  initial,
  submitLabel,
  busy,
  error,
  onSubmit,
  children,
}: {
  form: FormSection[];
  initial: FormValues;
  submitLabel: string;
  busy: boolean;
  error: unknown;
  onSubmit: (values: FormValues) => void;
  /** Shown under the save button. */
  children?: ReactNode;
}) {
  const colors = useColors();
  const [values, setValues] = useState(initial);
  // The height above the form (the header), which the keyboard calculation needs.
  const [top, setTop] = useState(0);
  const page = useRef<ComponentRef<typeof View>>(null);
  const errors = fieldErrors(error);
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.background }]}
      ref={page}
      onLayout={() => page.current?.measureInWindow((_x, y) => setTop(y))}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={styles.fill}>
        <ScrollView
          contentContainerStyle={styles.page}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          {form.map(({ title, fields }) => (
            <Card key={title} title={title}>
              {fields
                .filter(({ visible }) => visible?.(values) ?? true)
                .map((field) => (
                  <Control
                    key={field.key}
                    field={field}
                    value={values[field.key] ?? ''}
                    error={errors[field.key]}
                    onChange={(value) => setValues((old) => ({ ...old, [field.key]: value }))}
                  />
                ))}
            </Card>
          ))}
          {Boolean(error) && <Notice kind="error">{errorText(error)}</Notice>}
          <Button testID="save" label={submitLabel} busy={busy} onPress={() => onSubmit(values)} />
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

type ControlProps = {
  field: FieldSpec;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

const YES_NO = [
  { value: 'true', label: 'Da' },
  { value: 'false', label: 'Ne' },
];

/** Digits with a colon or a dot. */
const CLOCK_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric';

const KEYBOARD: Partial<Record<FieldSpec['kind'], TextInputProps>> = {
  text: { autoCapitalize: 'sentences' },
  multiline: { autoCapitalize: 'sentences', autoCorrect: true, multiline: true },
  number: { keyboardType: 'decimal-pad' },
  time: { keyboardType: CLOCK_KEYBOARD, placeholder: 'HH:MM' },
  phone: { keyboardType: 'phone-pad' },
  email: { keyboardType: 'email-address' },
};

function Control({ field, value, error, onChange }: ControlProps) {
  const { label, required, kind } = field;
  const common = { label, hint: hintOf(field, value), required, error };
  switch (kind) {
    case 'select':
      return (
        <SelectField
          {...common}
          value={value}
          options={field.options ?? []}
          emptyLabel={required ? undefined : 'Nije uneto'}
          onChange={onChange}
        />
      );
    case 'yesNo':
    case 'maybe':
      return (
        <SelectField
          {...common}
          value={value}
          options={YES_NO}
          emptyLabel={kind === 'maybe' ? 'Nije poznato' : undefined}
          onChange={onChange}
        />
      );
    case 'clinic':
      return <ClinicField {...common} value={value} onChange={onChange} />;
    case 'date':
      return <DateField {...common} value={value} onChange={onChange} />;
    default:
      return (
        <Field
          {...common}
          {...KEYBOARD[kind]}
          warning={field.warning?.(value)}
          value={value}
          onChangeText={onChange}
        />
      );
  }
}

type InputProps = Omit<ControlProps, 'field'> & {
  label: string;
  hint?: string;
  required?: boolean;
};

/** Typed, because a date of birth is years away in a calendar. */
function DateField({ value, onChange, ...common }: InputProps) {
  const [text, setText] = useState(value ? formatDate(value) : '');
  return (
    <Field
      {...common}
      placeholder="DD.MM.GGGG."
      keyboardType={CLOCK_KEYBOARD}
      value={text}
      onChangeText={(next) => {
        setText(next);
        // The server refuses what is not a date and names the field.
        onChange(parseDate(next) ?? next.trim());
      }}
      onBlur={() => {
        const date = parseDate(text);
        if (date) setText(formatDate(date));
      }}
    />
  );
}

function ClinicField({ value, onChange, ...common }: InputProps) {
  const clinics = useClinics();
  const options = (clinics.data?.items ?? []).map(({ id, name, city }) => ({
    value: id,
    label: city ? `${name}, ${city}` : name,
  }));
  if (value && !options.some((option) => option.value === value)) {
    options.unshift({ value, label: 'Učitavanje…' });
  }
  return (
    <SelectField
      {...common}
      error={common.error ?? (clinics.isError ? errorText(clinics.error) : undefined)}
      value={value}
      options={options}
      list
      emptyLabel="Nije uneto"
      onChange={onChange}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: {
    padding: space.md,
    paddingBottom: space.xl,
    gap: space.md,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
});
