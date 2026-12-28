import { errorText, resumePerimeter, unwrap, type PerimeterOut } from '@pet-tracker/api-client';
import {
  formatDateTime,
  isOverdue,
  mustConfirm,
  PAUSE_REASON,
  pauseText,
  RESUME_QUESTION,
  walkError,
} from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Footprints } from 'lucide-react';
import { liveFeed, useLive } from '../live';
import { Button, ButtonLink, ConfirmDialog, Notice } from './ui';

/** Everything that depends on the state of the perimeter. */
export function useRefreshPet() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      ...[['perimeter'], ['alarms'], ['pets'], ['lost']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
      liveFeed.refresh(),
    ]);
}

/** Whether the perimeter guards now, with the way to pause it and to turn it on again. */
export function PauseActions({ petId, perimeter }: { petId: string; perimeter: PerimeterOut }) {
  const { now } = useLive();
  const refresh = useRefreshPet();
  const resume = useMutation({
    mutationFn: async (confirm_outside: boolean) => {
      try {
        await unwrap(resumePerimeter({ path: { pet_id: petId }, body: { confirm_outside } }));
      } catch (error) {
        throw walkError(error);
      }
      await refresh();
    },
  });
  const { pause } = perimeter;
  const link = `/ljubimci/${petId}/pauza`;
  if (!pause) {
    return (
      <div className="flex flex-col gap-4">
        <p>Perimetar čuva ljubimca.</p>
        <ButtonLink kind="secondary" to={link}>
          <Footprints aria-hidden className="size-5" /> Pauziraj perimetar
        </ButtonLink>
      </div>
    );
  }
  const isUnsure = resume.isError && mustConfirm(resume.error);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-status-walk flex items-center gap-1.5 font-medium">
          <Footprints aria-hidden className="size-4 shrink-0" />
          {pauseText(pause, now)}
        </p>
        <p className="text-text-muted text-sm">
          {PAUSE_REASON[pause.reason]}, pauziran {formatDateTime(pause.since)}
        </p>
      </div>
      {isOverdue(pause, now) && (
        <Notice kind="warning">Vreme je isteklo. Pitajte vlasnika da li su se vratili.</Notice>
      )}
      <Button type="button" busy={resume.isPending} onClick={() => resume.mutate(false)}>
        Aktiviraj perimetar
      </Button>
      <ButtonLink kind="secondary" to={link}>
        Produži pauzu
      </ButtonLink>
      {resume.isError && !isUnsure && <Notice kind="error">{errorText(resume.error)}</Notice>}
      {isUnsure && (
        <ConfirmDialog
          title={RESUME_QUESTION.title}
          confirm={RESUME_QUESTION.confirm}
          onConfirm={() => resume.mutate(true)}
          onClose={() => resume.reset()}
        >
          <p>{errorText(resume.error)}</p>
          <p className="mt-2">{RESUME_QUESTION.text}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
