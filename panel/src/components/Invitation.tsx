import { errorText, sendInvitation, unwrap, type InvitationStatus } from '@pet-tracker/api-client';
import { formatDateTime, INVITATION_STATUS } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Notice, type Tone } from './ui';

const TONE: Record<InvitationStatus, Tone> = {
  NOT_INVITED: 'warning',
  INVITED: 'neutral',
  EXPIRED: 'warning',
  ACCEPTED: 'success',
};

type Account = { is_active: boolean; invitation_status: InvitationStatus };

export function AccountBadge({ is_active, invitation_status: status }: Account) {
  if (!is_active) return <Badge tone="danger">Deaktiviran</Badge>;
  return <Badge tone={TONE[status]}>{INVITATION_STATUS[status]}</Badge>;
}

export function InvitationPanel({ user }: { user: Account & { user_id: string; email: string } }) {
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: () => unwrap(sendInvitation({ body: { user_id: user.user_id } })),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const waiting = user.is_active && user.invitation_status !== 'ACCEPTED';
  return (
    <div className="flex flex-col items-start gap-4">
      <AccountBadge {...user} />
      {waiting && (
        <Button
          type="button"
          kind={user.invitation_status === 'INVITED' ? 'secondary' : 'primary'}
          busy={send.isPending}
          onClick={() => send.mutate()}
        >
          {user.invitation_status === 'NOT_INVITED'
            ? 'Pošalji pozivnicu'
            : 'Pošalji novu pozivnicu'}
        </Button>
      )}
      {send.isSuccess && (
        <Notice kind="success">
          Pozivnica je poslata na {user.email}. Važi do {formatDateTime(send.data.expires_at)}.
        </Notice>
      )}
      {send.isError && <Notice kind="error">{errorText(send.error)}</Notice>}
    </div>
  );
}
