import type { ReactNode } from 'react';

export function PhoneLink({ phone }: { phone: string }) {
  return (
    <a href={`tel:${phone}`} className="text-primary underline">
      {phone}
    </a>
  );
}

export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[12rem_1fr]">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-muted">{label}</dt>
            <dd className="mb-2 min-w-0 break-words whitespace-pre-line sm:mb-0">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
