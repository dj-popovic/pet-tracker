import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';

type FieldProps = ComponentProps<'input'> & { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, ...input }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className="border-control-border bg-surface aria-invalid:border-danger h-11 rounded-lg border px-3"
        {...input}
      />
      {note && (
        <p id={noteId} className={`text-sm ${error ? 'text-danger' : 'text-text-muted'}`}>
          {note}
        </p>
      )}
    </div>
  );
}

type ButtonProps = ComponentProps<'button'> & { busy?: boolean };

export function Button({ busy, children, ...button }: ButtonProps) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="bg-primary text-on-primary flex h-11 items-center justify-center gap-2 rounded-lg px-4 font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
      {...button}
    >
      {busy && (
        <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
      )}
      {children}
    </button>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'success'; children: ReactNode }) {
  const Icon = kind === 'error' ? CircleAlert : CircleCheck;
  const color =
    kind === 'error'
      ? 'bg-danger-surface text-danger border-danger'
      : 'bg-surface text-status-inside border-status-inside';
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex gap-2 rounded-lg border p-3 ${color}`}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

export function FullPage({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh place-items-center p-6">{children}</div>;
}
