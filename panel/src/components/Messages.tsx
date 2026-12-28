import {
  answerSimulatedCall,
  errorText,
  unwrap,
  type AlarmDetailOut,
  type CallAnswerIn,
  type MessageOut,
} from '@pet-tracker/api-client';
import { CHANNEL, formatTime, MESSAGE_STATUS, STEP } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing, MessageSquareText, Phone } from 'lucide-react';
import { Button, Card, Notice } from './ui';

const ICON = { PUSH: BellRing, SMS: MessageSquareText, CALL: Phone };
const NEXT = 4;

/** Who was told, how, and who is next. */
export function Messages({ alarm }: { alarm: AlarmDetailOut }) {
  const { messages, next_steps: steps } = alarm;
  if (messages.length === 0 && steps.length === 0) return null;
  return (
    <Card title="Ko je obavešten">
      <div className="flex flex-col gap-5">
        <Notice kind="warning">
          Probna verzija: poruke i pozivi su simulirani. Ništa se ne šalje i ništa se ne plaća.
        </Notice>
        {steps.length > 0 && (
          <section aria-labelledby="sledeci-koraci">
            <h3 id="sledeci-koraci" className="mb-2 font-semibold">
              Ako niko ne preuzme alarm
            </h3>
            <ol className="flex flex-col gap-1">
              {steps.slice(0, NEXT).map(({ step, due_at }) => (
                <li key={`${step}-${due_at}`} className="flex gap-3">
                  <span className="font-medium tabular-nums">{formatTime(due_at)}</span>
                  {STEP[step]}
                </li>
              ))}
            </ol>
            {steps.length > NEXT && (
              <p className="text-text-muted">i još {steps.length - NEXT}, na svakih 10 minuta</p>
            )}
          </section>
        )}
        {messages.length > 0 && (
          <ul className="flex flex-col gap-4">
            {messages.toReversed().map((message) => (
              <Message key={message.id} message={message} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Message({ message }: { message: MessageOut }) {
  const Icon = ICON[message.channel];
  return (
    <li className="flex gap-3">
      <Icon aria-hidden className="text-text-muted mt-1 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium">
            {CHANNEL[message.channel]}: {message.recipient}
          </span>
          <span className="text-text-muted">
            , {formatTime(message.sent_at)}, {MESSAGE_STATUS[message.status]}
          </span>
        </p>
        <p className="text-text-muted text-sm break-words">{message.body}</p>
        {message.status === 'RINGING' && <Answer call={message} />}
      </div>
    </li>
  );
}

const ANSWERS: [CallAnswerIn['answer'], string][] = [
  ['CONFIRMED', 'Pritisnuo 1'],
  ['VOICEMAIL', 'Govorna pošta'],
  ['NO_ANSWER', 'Nije se javio'],
];

/** Stands in for the called person. */
function Answer({ call }: { call: MessageOut }) {
  const queryClient = useQueryClient();
  const answer = useMutation({
    mutationFn: (what: CallAnswerIn['answer']) =>
      unwrap(answerSimulatedCall({ path: { call_id: call.id }, body: { answer: what } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['alarms'] }),
  });
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div role="group" aria-label="Isprobaj odgovor na poziv" className="flex flex-wrap gap-2">
        {ANSWERS.map(([what, label]) => (
          <Button
            key={what}
            type="button"
            kind="secondary"
            busy={answer.isPending}
            onClick={() => answer.mutate(what)}
          >
            {label}
          </Button>
        ))}
      </div>
      {answer.isError && <Notice kind="error">{errorText(answer.error)}</Notice>}
    </div>
  );
}
