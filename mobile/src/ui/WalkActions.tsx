import {
  errorText,
  pausePerimeter,
  resumePerimeter,
  type LivePetOut,
} from '@pet-tracker/api-client';
import {
  extendForm,
  formatUntil,
  isOverdue,
  mustConfirm,
  PAUSE_VALUES,
  pauseBody,
  pauseForm,
  RESUME_QUESTION,
  walkError,
  type FormValues,
} from '@pet-tracker/domain';
import { useMutation } from '@tanstack/react-query';
import { Clock, Footprints, House } from 'lucide-react-native';
import { useState } from 'react';
import { liveFeed } from '@/live';
import { confirm } from '@/platform/confirm';
import { session } from '@/session';
import { Button, Notice } from './components';
import { RecordForm } from './RecordForm';
import { Sheet } from './Sheet';

type Failure = { pet: LivePetOut; error: unknown };

const OWNER = { start: 'Krećem u šetnju', end: 'Vratili smo se', extend: 'Produži' };
const STAFF = {
  start: 'Pauziraj perimetar',
  end: 'Aktiviraj perimetar',
  extend: 'Produži pauzu',
};

/**
 * Starts, extends and ends a pause. What the user sees always comes from the server, so nothing
 * looks changed before the server has answered.
 *
 * `others`: the other pets of the same owner, for doing it for all of them at once.
 */
export function WalkActions({
  pet,
  now,
  others = [],
  staff = false,
}: {
  pet: LivePetOut;
  now: number;
  others?: LivePetOut[];
  staff?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const free = others.filter(({ status, perimeter }) => {
    return status === 'ACTIVE' && perimeter?.state === 'ARMED';
  });
  const walking = [pet, ...others.filter(({ perimeter }) => perimeter?.state === 'PAUSED')];
  const pause = pet.perimeter?.pause ?? null;

  const start = useMutation({
    mutationFn: (values: FormValues) => {
      const body = pauseBody(values, now, pause);
      const pets = values.all === 'true' ? [pet, ...free] : [pet];
      return forEach(pets, ({ pet_id }) =>
        session.request((options) => pausePerimeter({ ...options, path: { pet_id }, body })),
      ).then(unlessNone(pets));
    },
    onSuccess: () => setIsOpen(false),
  });
  const end = useMutation({ mutationFn: (pets: LivePetOut[]) => resume(pets) });

  if (!pet.perimeter || pet.status === 'LOST') return null;
  const text = staff ? STAFF : OWNER;
  const failed = [...(start.data ?? []), ...(end.data ?? [])];
  const isBusy = start.isPending || end.isPending;
  const open = () => {
    start.reset();
    end.reset();
    setIsOpen(true);
  };
  const back = (pets: LivePetOut[]) => {
    start.reset();
    end.mutate(pets);
  };
  return (
    <>
      {pause ? (
        <>
          {isOverdue(pause, now) && (
            <Notice kind="warning">
              {`Vreme je isteklo u ${formatUntil(pause.until, now)}, a perimetar je i dalje pauziran. ${
                staff ? 'Pitajte vlasnika da li su se vratili.' : 'Da li ste se vratili?'
              }`}
            </Notice>
          )}
          <Button big icon={House} label={text.end} busy={isBusy} onPress={() => back([pet])} />
          {walking.length > 1 && (
            <Button
              kind="secondary"
              icon={House}
              label={`${text.end}, svi (${walking.length})`}
              busy={isBusy}
              onPress={() => back(walking)}
            />
          )}
          <Button kind="secondary" icon={Clock} label={text.extend} busy={isBusy} onPress={open} />
        </>
      ) : (
        <Button big icon={Footprints} label={text.start} busy={isBusy} onPress={open} />
      )}
      {end.isError && <Notice kind="error">{errorText(end.error)}</Notice>}
      {failed.length > 0 && (
        <Notice kind="error">
          {['Perimetar nije promenjen za ove ljubimce:', ...failed.map(explain)].join('\n')}
        </Notice>
      )}
      <Sheet
        title={pause ? text.extend : text.start}
        visible={isOpen}
        onClose={() => setIsOpen(false)}
      >
        <RecordForm
          form={pause ? extendForm(now) : pauseForm(now, free.length)}
          initial={PAUSE_VALUES}
          submitLabel={pause ? 'Produži pauzu' : 'Pauziraj perimetar'}
          busy={start.isPending}
          error={start.error}
          onSubmit={(values) => start.mutate(values)}
        />
      </Sheet>
    </>
  );
}

const explain = ({ pet, error }: Failure) => `${pet.name}: ${errorText(error)}`;

/** Returns the pets for which it did not work. */
async function forEach(
  pets: LivePetOut[],
  call: (pet: LivePetOut) => Promise<unknown>,
): Promise<Failure[]> {
  const results = await Promise.allSettled(pets.map(call));
  // Also after an error: the answer may have been lost on its way.
  await liveFeed.refresh();
  return results.flatMap((result, index) => {
    const pet = pets[index];
    return result.status === 'rejected' && pet
      ? [{ pet, error: walkError(result.reason as unknown) }]
      : [];
  });
}

/** When it worked for nobody, that is an error of the whole. */
function unlessNone(pets: LivePetOut[]) {
  return (failed: Failure[]) => {
    if (pets.length === 1 && failed[0]) throw failed[0].error;
    return failed;
  };
}

const resumeCall =
  (confirm_outside: boolean) =>
  ({ pet_id }: LivePetOut) =>
    session.request((options) =>
      resumePerimeter({ ...options, path: { pet_id }, body: { confirm_outside } }),
    );

async function resume(pets: LivePetOut[]): Promise<Failure[]> {
  const failed = await forEach(pets, resumeCall(false));
  const unsure = failed.filter(({ error }) => mustConfirm(error));
  const others = failed.filter(({ error }) => !mustConfirm(error));
  if (unsure.length > 0) {
    const agreed = await confirm({
      title: RESUME_QUESTION.title,
      message: [...unsure.map(explain), RESUME_QUESTION.text].join('\n\n'),
      confirm: RESUME_QUESTION.confirm,
      cancel: 'Odustani',
    });
    if (agreed) {
      const again = unsure.map(({ pet }) => pet);
      others.push(...(await forEach(again, resumeCall(true))));
    }
  }
  return unlessNone(pets)(others);
}
