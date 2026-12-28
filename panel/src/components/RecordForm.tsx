import { errorText, fieldErrors, listClinics, unwrap } from '@pet-tracker/api-client';
import {
  formatDate,
  hintOf,
  parseDate,
  type FieldSpec,
  type FormSection,
  type FormValues,
} from '@pet-tracker/domain';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PlaceField } from './PlaceField';
import { Button, ButtonLink, Card, Field, Notice, Select, TextArea } from './ui';

const WIDE = new Set(['multiline', 'place']);

/** Draws a form described in `@pet-tracker/domain`. What was typed survives a failed save. */
export function RecordForm({
  form,
  initial,
  submitLabel,
  cancelTo,
  busy,
  error,
  onSubmit,
  children,
}: {
  form: FormSection[];
  initial: FormValues;
  submitLabel: string;
  /** Without it the form is a part of a page that has more. */
  cancelTo?: string;
  busy: boolean;
  error: unknown;
  onSubmit: (values: FormValues) => void;
  /** Shown above the buttons. */
  children?: ReactNode;
}) {
  const [values, setValues] = useState(initial);
  const errors = fieldErrors(error);
  const element = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!error) return;
    const field = element.current?.querySelector<HTMLElement>('[aria-invalid]');
    field?.focus();
  }, [error]);

  return (
    <form
      ref={element}
      // The server checks everything and names the fields, in our language.
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      {form.map(({ title, note, fields }) => (
        <Card key={title} title={title}>
          {note && <p className="text-text-muted mb-5">{note}</p>}
          <div className="@container">
            <div className="grid gap-5 @md:grid-cols-2">
              {fields
                .filter(({ visible }) => visible?.(values) ?? true)
                .map((field) => (
                  <div key={field.key} className={WIDE.has(field.kind) ? '@md:col-span-2' : ''}>
                    <FormControl
                      field={field}
                      value={values[field.key] ?? ''}
                      error={errors[field.key]}
                      onChange={(value) => setValues((old) => ({ ...old, [field.key]: value }))}
                    />
                  </div>
                ))}
            </div>
          </div>
        </Card>
      ))}
      {children}
      {Boolean(error) && <Notice kind="error">{errorText(error)}</Notice>}
      <div className="flex gap-3">
        <Button busy={busy}>{submitLabel}</Button>
        {cancelTo && (
          <ButtonLink kind="secondary" to={cancelTo}>
            Odustani
          </ButtonLink>
        )}
      </div>
    </form>
  );
}

function FormControl({
  field,
  value,
  error,
  onChange,
}: {
  field: FieldSpec;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const { key, label, kind, required } = field;
  const common = {
    name: key,
    label,
    hint: hintOf(field, value),
    error,
    required,
    marked: required,
    warning: field.warning?.(value),
    value,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  switch (kind) {
    case 'multiline':
      return <TextArea {...common} />;
    case 'select':
      return (
        <Select {...common}>
          <option value="">{required ? 'Izaberite' : 'Nije uneto'}</option>
          <Choices options={field.options ?? []} />
        </Select>
      );
    case 'yesNo':
    case 'maybe':
      return (
        <Select {...common}>
          <option value="">{kind === 'yesNo' ? 'Izaberite' : 'Nije poznato'}</option>
          <option value="true">Da</option>
          <option value="false">Ne</option>
        </Select>
      );
    case 'clinic':
      return <ClinicSelect {...common} />;
    case 'date':
      return <DateField {...common} onChange={onChange} />;
    case 'place':
      return <PlaceField {...common} onChange={onChange} />;
    case 'time':
      return <Field autoComplete="off" placeholder="HH:MM" {...common} />;
    case 'number':
      return <Field inputMode="decimal" autoComplete="off" {...common} />;
    case 'email':
      return <Field type="email" autoComplete="off" {...common} />;
    case 'phone':
      return <Field type="tel" autoComplete="off" {...common} />;
    case 'text':
      return <Field autoComplete="off" {...common} />;
  }
}

/** The browser's own date field follows the computer's language, and 5/11 is then read as May. */
function DateField({
  value,
  onChange,
  ...field
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const [text, setText] = useState(value ? formatDate(value) : '');
  return (
    <Field
      {...field}
      autoComplete="off"
      placeholder="DD.MM.GGGG."
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        // The server refuses what is not a date and names the field.
        onChange(parseDate(event.target.value) ?? event.target.value.trim());
      }}
      onBlur={() => {
        const date = parseDate(text);
        if (date) setText(formatDate(date));
      }}
    />
  );
}

function Choices({ options }: { options: { value: string; label: string }[] }) {
  return options.map((option) => (
    <option key={option.value} value={option.value}>
      {option.label}
    </option>
  ));
}

function ClinicSelect(props: Omit<Parameters<typeof Select>[0], 'children'>) {
  const clinics = useQuery({
    queryKey: ['clinics', 'all'],
    queryFn: () => unwrap(listClinics({ query: { limit: 200 } })),
  });
  // Until the list arrives, a chosen clinic must not look empty.
  const unknown = props.value && !clinics.data?.items.some((clinic) => clinic.id === props.value);
  return (
    <Select
      {...props}
      error={props.error ?? (clinics.isError ? errorText(clinics.error) : undefined)}
    >
      <option value="">Nije uneto</option>
      {unknown && <option value={String(props.value)}>Učitavanje…</option>}
      {clinics.data?.items.map(({ id, name, city }) => (
        <option key={id} value={id}>
          {city ? `${name}, ${city}` : name}
        </option>
      ))}
    </Select>
  );
}
