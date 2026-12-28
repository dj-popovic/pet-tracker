import { getPerimeter, pausePerimeter, unwrap } from '@pet-tracker/api-client';
import {
  extendForm,
  PAUSE_VALUES,
  pauseBody,
  pauseForm,
  walkError,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { Page, QueryView } from '../components/Page';
import { useRefreshPet } from '../components/PauseActions';
import { RecordForm } from '../components/RecordForm';
import { Notice } from '../components/ui';
import { useLive } from '../live';
import { usePet } from './PetsPages';

/** Pauses the perimeter of one pet, or extends the pause that is on. */
export function PausePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const refresh = useRefreshPet();
  const { now } = useLive();
  const back = `/ljubimci/${id}`;
  const pet = usePet(id);
  const perimeter = useQuery({
    queryKey: ['perimeter', id],
    queryFn: () => unwrap(getPerimeter({ path: { pet_id: id } })),
  });
  const pause = perimeter.data?.pause ?? null;
  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      try {
        const body = pauseBody(values, now, pause);
        await unwrap(pausePerimeter({ path: { pet_id: id }, body }));
      } catch (error) {
        throw walkError(error);
      }
      await refresh();
      await navigate(back);
    },
  });
  const title = pause ? 'Produženje pauze' : 'Pauza perimetra';
  return (
    <Page
      title={pet.data ? `${title}: ${pet.data.name}` : title}
      back={{ to: back, label: 'Nazad' }}
      narrow
    >
      <QueryView query={perimeter}>
        {(data) =>
          data ? (
            <RecordForm
              form={pause ? extendForm(now) : pauseForm(now)}
              initial={PAUSE_VALUES}
              submitLabel={pause ? 'Produži pauzu' : 'Pauziraj perimetar'}
              cancelTo={back}
              busy={save.isPending}
              error={save.error}
              onSubmit={(values) => save.mutate(values)}
            />
          ) : (
            <Notice kind="warning">Perimetar još nije nacrtan, pa nema šta da se pauzira.</Notice>
          )
        }
      </QueryView>
    </Page>
  );
}
