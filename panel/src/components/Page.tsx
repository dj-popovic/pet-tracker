import { errorText } from '@pet-tracker/api-client';
import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, Loading, Notice } from './ui';

export function Page({
  title,
  back,
  actions,
  narrow = false,
  children,
}: {
  title: string;
  back?: { to: string; label: string };
  actions?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`mx-auto flex flex-col gap-6 p-8 ${narrow ? 'max-w-3xl' : 'max-w-6xl'}`}>
      <header className="flex flex-col gap-2">
        {back && (
          <Link to={back.to} className="text-primary flex w-fit items-center gap-1.5 font-medium">
            <ArrowLeft aria-hidden className="size-4" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  );
}

/** Loading, error with a retry, or the data. */
export function QueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  // Old data stays on the screen when a refresh fails.
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return <Loading />;
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4 p-8">
      <Notice kind="error">{errorText(query.error)}</Notice>
      <Button type="button" busy={query.isFetching} onClick={() => query.refetch()}>
        Pokušaj ponovo
      </Button>
    </div>
  );
}
