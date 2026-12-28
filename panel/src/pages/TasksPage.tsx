import { completeTask, errorText, listTasks, unwrap, type TaskOut } from '@pet-tracker/api-client';
import { formatDateTime } from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink, useSearchParams } from 'react-router';
import { useMe } from '../auth';
import { Page, QueryView } from '../components/Page';
import { DataRequests } from '../components/DataRequests';
import { Button, ButtonLink, Card, EmptyState, Notice } from '../components/ui';

const TITLE = { CHECK_PERIMETER: 'Proveri perimetar', LOW_BATTERY: 'Prazna baterija' };

export function TasksPage() {
  const [params] = useSearchParams();
  const isAdmin = useMe().data?.role === 'ADMIN';
  const view = params.get('prikaz');
  if (isAdmin && view === 'zahtevi') {
    return (
      <Frame view={view} isAdmin>
        <DataRequests />
      </Frame>
    );
  }
  return (
    <Frame view={view} isAdmin={isAdmin}>
      <Tasks completed={view === 'zavrseni'} />
    </Frame>
  );
}

function Frame({
  view,
  isAdmin,
  children,
}: {
  view: string | null;
  isAdmin: boolean;
  children: ReactNode;
}) {
  return (
    <Page title="Zadaci" narrow>
      <nav aria-label="Prikaz zadataka" className="flex flex-wrap gap-2">
        <Tab to="/zadaci" active={view !== 'zavrseni' && view !== 'zahtevi'}>
          Otvoreni
        </Tab>
        <Tab to="/zadaci?prikaz=zavrseni" active={view === 'zavrseni'}>
          Završeni
        </Tab>
        {isAdmin && (
          <Tab to="/zadaci?prikaz=zahtevi" active={view === 'zahtevi'}>
            Zahtevi vlasnika
          </Tab>
        )}
      </nav>
      {children}
    </Page>
  );
}

function Tasks({ completed }: { completed: boolean }) {
  const tasks = useQuery({
    queryKey: ['tasks', completed],
    queryFn: () => unwrap(listTasks({ query: { completed, limit: 200 } })),
  });
  return (
    <QueryView query={tasks}>
      {({ items, total }) => (
        <>
          {items.map((task) => (
            <Task key={task.id} task={task} />
          ))}
          {total > items.length && (
            <p>
              Prikazano je prvih {items.length} od {total}.
            </p>
          )}
          {total === 0 && (
            <Card>
              <EmptyState icon={ClipboardCheck}>
                {completed ? 'Još nema završenih zadataka.' : 'Nema otvorenih zadataka.'}
              </EmptyState>
            </Card>
          )}
        </>
      )}
    </QueryView>
  );
}

function Tab({ to, active, children }: { to: string; active: boolean; children: string }) {
  return (
    <NavLink
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`border-control-border flex min-h-11 items-center rounded-lg border px-4 font-medium ${
        active ? 'bg-primary text-on-primary' : 'bg-surface'
      }`}
    >
      {children}
    </NavLink>
  );
}

function Task({ task }: { task: TaskOut }) {
  const queryClient = useQueryClient();
  const complete = useMutation({
    mutationFn: () => unwrap(completeTask({ path: { task_id: task.id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
  });
  return (
    <Card title={`${TITLE[task.type]}: ${task.pet_name}`}>
      <p className="text-text-muted">
        Vlasnik: {task.owner_name}. Otvoren {formatDateTime(task.created_at)}
      </p>
      {task.type === 'LOW_BATTERY' && (
        <p className="mt-4">
          Baterija ogrlice je ispod 10%. Proverite sa vlasnikom da li ju je napunio.
        </p>
      )}
      <ul className="my-4 flex flex-col gap-2">
        {task.changes.map((change, index) => (
          // The list only grows, so the position is a stable key.
          <li key={index}>
            <span className="font-medium">
              {change.source === 'PET' ? 'Ljubimac sada boravi na: ' : 'Vlasnik ima novu adresu: '}
            </span>
            {change.new} <span className="text-text-muted">(ranije {change.old})</span>
          </li>
        ))}
      </ul>
      {complete.isError && (
        <div className="mb-4">
          <Notice kind="error">{errorText(complete.error)}</Notice>
        </div>
      )}
      {task.completed_at ? (
        <p>
          Završeno {formatDateTime(task.completed_at)}
          {task.completed_by && `, ${task.completed_by.first_name} ${task.completed_by.last_name}`}
        </p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {task.type === 'CHECK_PERIMETER' && (
            <ButtonLink to={`/ljubimci/${task.pet_id}/perimetar`}>Otvori perimetar</ButtonLink>
          )}
          <Button
            type="button"
            kind="secondary"
            busy={complete.isPending}
            onClick={() => complete.mutate()}
          >
            Označi kao završeno
          </Button>
          <ButtonLink kind="secondary" to={`/ljubimci/${task.pet_id}`}>
            Otvori ljubimca
          </ButtonLink>
        </div>
      )}
    </Card>
  );
}
