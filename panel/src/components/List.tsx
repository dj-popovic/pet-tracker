import { plural } from '@pet-tracker/domain';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { QueryView } from './Page';
import { Button, EmptyState } from './ui';

const PAGE_SIZE = 50;

type PageOf<T> = { items: T[]; total: number };
export type Column<T> = { title: string; cell: (item: T) => ReactNode };
type ListQuery = { q?: string; limit: number; offset: number };

/** A searchable, paged table. The search and the page are in the address, so links keep them. */
export function RecordList<T extends { id: string }, F extends object = object>({
  queryKey,
  filters,
  load,
  columns,
  rowLink,
  searchLabel,
  icon,
  empty,
}: {
  queryKey: string;
  /** Sent with the search. The page that has them keeps them in the address. */
  filters?: F;
  load: (query: ListQuery & F) => Promise<PageOf<T>>;
  columns: Column<T>[];
  /** The first column links here. */
  rowLink?: (item: T) => string;
  searchLabel: string;
  icon: LucideIcon;
  empty: string;
}) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('strana')) || 1);
  const [text, setText] = useState(q);
  // The browser's back button changes the address without typing.
  const [shownFor, setShownFor] = useState(q);
  if (shownFor !== q) {
    setShownFor(q);
    if (text.trim() !== q) setText(q);
  }

  useEffect(() => {
    if (text.trim() === q) return;
    const timer = setTimeout(
      () =>
        setParams(
          (old) => {
            const next = new URLSearchParams(old);
            if (text.trim()) next.set('q', text.trim());
            else next.delete('q');
            next.delete('strana');
            return next;
          },
          { replace: true },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [text, q, setParams]);

  const query = useQuery({
    queryKey: [queryKey, 'list', q, page, filters],
    queryFn: () =>
      load({
        ...(filters as F),
        q: q || undefined,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });
  const goTo = (next: number) =>
    setParams((old) => {
      const changed = new URLSearchParams(old);
      changed.set('strana', String(next));
      return changed;
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-md">
        <Search
          aria-hidden
          className="text-text-muted pointer-events-none absolute top-3 left-3 size-5"
        />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="border-control-border bg-surface placeholder:text-text-muted h-11 w-full rounded-lg border pr-3 pl-10"
        />
      </div>
      <QueryView query={query}>
        {({ items, total }) => {
          const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
          if (total === 0) {
            return (
              <div className="bg-surface border-border rounded-2xl border">
                <EmptyState icon={icon}>
                  {q
                    ? `Nema rezultata za „${q}“. Proverite pravopis ili tražite kraći tekst.`
                    : empty}
                </EmptyState>
              </div>
            );
          }
          return (
            <>
              <DataTable columns={columns} items={items} rowLink={rowLink} />
              <div className="flex items-center justify-between gap-4">
                <p className="text-text-muted" role="status">
                  {plural(total, 'rezultat', 'rezultata', 'rezultata')}
                </p>
                {pages > 1 && (
                  <nav aria-label="Strane" className="flex items-center gap-3">
                    <Button
                      type="button"
                      kind="secondary"
                      disabled={page <= 1}
                      onClick={() => goTo(page - 1)}
                    >
                      <ChevronLeft aria-hidden className="size-5" /> Prethodna
                    </Button>
                    <span>
                      {page} od {pages}
                    </span>
                    <Button
                      type="button"
                      kind="secondary"
                      disabled={page >= pages}
                      onClick={() => goTo(page + 1)}
                    >
                      Sledeća <ChevronRight aria-hidden className="size-5" />
                    </Button>
                  </nav>
                )}
              </div>
            </>
          );
        }}
      </QueryView>
    </div>
  );
}

export function DataTable<T extends { id: string }>({
  columns,
  items,
  rowLink,
}: {
  columns: Column<T>[];
  items: T[];
  rowLink?: (item: T) => string;
}) {
  return (
    <div className="bg-surface border-border overflow-x-auto rounded-2xl border">
      <table className="w-full text-left">
        <thead className="text-text-muted border-border border-b text-sm">
          <tr>
            {columns.map(({ title }) => (
              <th key={title} scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr
              key={item.id}
              className="border-border hover:bg-background relative border-b last:border-b-0"
            >
              {columns.map(({ title, cell }, index) => (
                <td key={title} className="px-4 py-3">
                  {index === 0 && rowLink ? (
                    // The link covers the whole row.
                    <Link
                      to={rowLink(item)}
                      className="font-medium after:absolute after:inset-0 hover:underline"
                    >
                      {cell(item)}
                    </Link>
                  ) : (
                    cell(item)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
