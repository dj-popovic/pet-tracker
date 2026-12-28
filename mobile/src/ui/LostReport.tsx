import {
  closeLostReport,
  getLostReport,
  reportLost,
  type LostReportClose,
  type LostReportIn,
  type PetStatus,
} from '@pet-tracker/api-client';
import {
  CLOSE_FORM,
  CLOSE_VALUES,
  closeBody,
  formatDateTime,
  LOST_FORM,
  LOST_KIND,
  lostBody,
  lostValues,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Siren } from 'lucide-react-native';
import { useState } from 'react';
import { liveFeed } from '@/live';
import { confirm } from '@/platform/confirm';
import { session } from '@/session';
import { Button } from './components';
import { Card, Detail, QueryView } from './page';
import { RecordForm } from './RecordForm';
import { Sheet } from './Sheet';

type Props = { pet: { id: string; name: string; status: PetStatus }; now: number };

/** Reports a lost or stolen pet, or shows the report and closes it. */
export function LostReport({ pet, now }: Props) {
  if (pet.status === 'LOST') return <OpenReport pet={pet} />;
  return pet.status === 'ACTIVE' ? <NewReport pet={pet} now={now} /> : null;
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['pets'] }),
      queryClient.invalidateQueries({ queryKey: ['lost'] }),
      liveFeed.refresh(),
    ]);
}

function NewReport({ pet, now }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const refresh = useRefresh();
  const report = useMutation({
    mutationFn: async (values: FormValues) => {
      const body: LostReportIn = lostBody(values, now);
      const agreed = await confirm({
        title: `Prijaviti nestanak: ${pet.name}?`,
        message: 'Otvara se kritičan alarm, a pauza perimetra se prekida.',
        confirm: 'Prijavi nestanak',
        cancel: 'Odustani',
      });
      if (!agreed) return;
      await session.request((options) =>
        reportLost({ ...options, path: { pet_id: pet.id }, body }),
      );
      await refresh();
      setIsOpen(false);
    },
  });
  return (
    <>
      <Button
        kind="danger"
        icon={Siren}
        label="Prijavi nestanak"
        onPress={() => {
          report.reset();
          setIsOpen(true);
        }}
      />
      <Sheet
        title={`Prijava nestanka: ${pet.name}`}
        visible={isOpen}
        onClose={() => setIsOpen(false)}
      >
        <RecordForm
          form={LOST_FORM}
          initial={lostValues(now)}
          submitLabel="Prijavi nestanak"
          busy={report.isPending}
          error={report.error}
          onSubmit={(values) => report.mutate(values)}
        />
      </Sheet>
    </>
  );
}

function OpenReport({ pet }: Pick<Props, 'pet'>) {
  const [isOpen, setIsOpen] = useState(false);
  const refresh = useRefresh();
  const report = useQuery({
    queryKey: ['lost', pet.id],
    queryFn: () =>
      session.request((options) => getLostReport({ ...options, path: { pet_id: pet.id } })),
  });
  const close = useMutation({
    mutationFn: async (values: FormValues) => {
      const body: LostReportClose = closeBody(values);
      await session.request((options) =>
        closeLostReport({ ...options, path: { pet_id: pet.id }, body }),
      );
      await refresh();
    },
  });
  return (
    <Card title="Prijavljen nestanak">
      <QueryView query={report}>
        {(data) =>
          data && (
            <>
              <Detail label="Šta se desilo" value={LOST_KIND[data.kind]} />
              <Detail
                label="Prijavljeno"
                value={`${formatDateTime(data.reported_at)}, ${data.reported_by}`}
              />
              {data.last_seen_at && (
                <Detail label="Poslednji put viđen" value={formatDateTime(data.last_seen_at)} />
              )}
              {data.last_seen_note && <Detail label="Gde i kako" value={data.last_seen_note} />}
            </>
          )
        }
      </QueryView>
      <Button
        icon={CircleCheck}
        label="Zatvori prijavu"
        onPress={() => {
          close.reset();
          setIsOpen(true);
        }}
      />
      <Sheet
        title={`Zatvaranje prijave: ${pet.name}`}
        visible={isOpen}
        onClose={() => setIsOpen(false)}
      >
        <RecordForm
          form={CLOSE_FORM}
          initial={CLOSE_VALUES}
          submitLabel="Zatvori prijavu"
          busy={close.isPending}
          error={close.error}
          onSubmit={(values) => close.mutate(values)}
        />
      </Sheet>
    </Card>
  );
}
