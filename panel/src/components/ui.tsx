import {
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';

const CONTROL =
  'border-control-border bg-surface aria-invalid:border-danger w-full rounded-lg border px-3';

type Common = {
  label: string;
  hint?: string;
  error?: string;
  warning?: string;
  /** Shows a star. For forms where only some of the fields are required. */
  marked?: boolean;
};

/** A label, a control and the text under it. The control gets the ids that connect them. */
function Labelled({
  label,
  hint,
  error,
  warning,
  marked,
  children,
}: Common & {
  children: (ids: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? warning ?? hint;
  const color = error ? 'text-danger' : warning ? 'text-status-checking' : 'text-text-muted';
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
        {marked && (
          <span aria-hidden className="text-text-muted">
            {' *'}
          </span>
        )}
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': note ? noteId : undefined,
      })}
      {note && (
        <p id={noteId} className={`text-sm ${color}`}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  warning,
  marked,
  ...input
}: ComponentProps<'input'> & Common) {
  return (
    <Labelled {...{ label, hint, error, warning, marked }}>
      {(ids) => <input className={`${CONTROL} h-11`} {...ids} {...input} />}
    </Labelled>
  );
}

export function TextArea({
  label,
  hint,
  error,
  warning,
  marked,
  ...input
}: ComponentProps<'textarea'> & Common) {
  return (
    <Labelled {...{ label, hint, error, warning, marked }}>
      {(ids) => <textarea rows={3} className={`${CONTROL} py-2`} {...ids} {...input} />}
    </Labelled>
  );
}

export function Select({
  label,
  hint,
  error,
  warning,
  marked,
  ...input
}: ComponentProps<'select'> & Common) {
  return (
    <Labelled {...{ label, hint, error, warning, marked }}>
      {(ids) => <select className={`${CONTROL} h-11`} {...ids} {...input} />}
    </Labelled>
  );
}

const BUTTON =
  'flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-semibold transition-opacity hover:opacity-90 disabled:opacity-60';
const BUTTON_KIND = {
  primary: 'bg-primary text-on-primary',
  secondary: 'border-control-border bg-surface border',
  danger: 'border-danger text-danger bg-surface border',
};

type ButtonProps = ComponentProps<'button'> & {
  busy?: boolean;
  kind?: keyof typeof BUTTON_KIND;
};

export function Button({ busy, kind = 'primary', children, ...button }: ButtonProps) {
  return (
    <button type="submit" disabled={busy} className={`${BUTTON} ${BUTTON_KIND[kind]}`} {...button}>
      {busy && (
        <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
      )}
      {children}
    </button>
  );
}

export function ButtonLink({
  kind = 'primary',
  ...link
}: ComponentProps<typeof Link> & { kind?: keyof typeof BUTTON_KIND }) {
  return <Link className={`${BUTTON} ${BUTTON_KIND[kind]}`} {...link} />;
}

const TONE = {
  success: { icon: CircleCheck, color: 'text-status-inside' },
  warning: { icon: TriangleAlert, color: 'text-status-checking' },
  danger: { icon: CircleAlert, color: 'text-danger' },
  neutral: { icon: null, color: 'text-text-muted' },
} as const;

export type Tone = keyof typeof TONE;

/** Color is never alone: there is always the text, and an icon when it matters. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { icon: Icon, color } = TONE[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${color}`}>
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      {children}
    </span>
  );
}

export function Notice({
  kind,
  children,
}: {
  kind: 'error' | 'success' | 'warning';
  children: ReactNode;
}) {
  const { icon: Icon, style } = {
    error: { icon: CircleAlert, style: 'bg-danger-surface text-danger border-danger' },
    success: { icon: CircleCheck, style: 'bg-surface text-status-inside border-status-inside' },
    warning: {
      icon: TriangleAlert,
      style: 'bg-surface text-status-checking border-status-checking',
    },
  }[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex gap-2 rounded-lg border p-3 ${style}`}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="bg-surface border-border rounded-2xl border p-6">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  children,
  action,
}: {
  icon: LucideIcon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="text-text-muted flex flex-col items-center gap-3 p-10 text-center">
      <Icon aria-hidden className="size-10" />
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Loading() {
  return (
    <div className="grid place-items-center p-10">
      <LoaderCircle
        role="status"
        aria-label="Učitavanje"
        className="text-primary size-8 animate-spin motion-reduce:animate-none"
      />
    </div>
  );
}

/** Only for what cannot be undone. The buttons say what they do. */
export function ConfirmDialog({
  title,
  confirm,
  cancel = 'Odustani',
  busy,
  error,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirm: string;
  cancel?: string;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="bg-surface text-text border-border m-auto w-full max-w-md rounded-2xl border p-6 backdrop:bg-black/50"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        {title}
      </h2>
      <div className="text-text-muted mt-2">{children}</div>
      {error && (
        <div className="mt-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button type="button" kind="secondary" onClick={() => dialog.current?.close()}>
          {cancel}
        </Button>
        <Button type="button" kind="danger" busy={busy} onClick={onConfirm}>
          {confirm}
        </Button>
      </div>
    </dialog>
  );
}

export function FullPage({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh place-items-center p-6">{children}</div>;
}
