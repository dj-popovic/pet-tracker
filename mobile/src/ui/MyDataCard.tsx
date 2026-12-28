import {
  errorText,
  fieldErrors,
  listMyDataRequests,
  requestDataDeletion,
  requestDataExport,
  type DataRequestOut,
} from '@pet-tracker/api-client';
import { DATA_REQUEST_KIND, DATA_REQUEST_STATUS, formatDate } from '@pet-tracker/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking } from 'react-native';
import { pageUrl } from '@/api';
import { session } from '@/session';
import { Button, Field, Notice, Txt } from './components';
import { Card, Detail, QueryView } from './page';

const KEY = ['data-requests'];

/** A copy of all personal data, or its deletion. An admin handles both. */
export function MyDataCard() {
  const queryClient = useQueryClient();
  const [isDeleting, setIsDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const requests = useQuery({
    queryKey: KEY,
    queryFn: () => session.request((options) => listMyDataRequests(options)),
  });
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: KEY });
  const askExport = useMutation({
    mutationFn: () => session.request((options) => requestDataExport(options)),
    onSuccess,
  });
  const askDeletion = useMutation({
    mutationFn: () =>
      session.request((options) => requestDataDeletion({ ...options, body: { password } })),
    onSuccess: async () => {
      await onSuccess();
      setIsDeleting(false);
      setPassword('');
    },
  });

  return (
    <Card title="Moji podaci">
      <QueryView query={requests}>
        {(data) => {
          const isOpen = (kind: DataRequestOut['kind']) =>
            data.some((request) => request.kind === kind && request.status === 'OPEN');
          return (
            <>
              {data.map(({ id, kind, status, created_at, closed_at }) => (
                <Detail
                  key={id}
                  label={`${DATA_REQUEST_KIND[kind]}, zatraženo ${formatDate(created_at)}`}
                  value={
                    status === 'OPEN'
                      ? 'Čeka na odgovor, najviše 30 dana'
                      : `${DATA_REQUEST_STATUS[status]} ${closed_at ? formatDate(closed_at) : ''}`
                  }
                />
              ))}
              {askExport.isError && <Notice kind="error">{errorText(askExport.error)}</Notice>}
              {!isOpen('EXPORT') && (
                <>
                  <Txt variant="note">
                    Kopija svega što čuvamo o vama i ljubimcu stiže na vaš email.
                  </Txt>
                  <Button
                    kind="secondary"
                    label="Zatraži kopiju podataka"
                    busy={askExport.isPending}
                    onPress={() => askExport.mutate()}
                  />
                </>
              )}
              {!isOpen('DELETION') && !isDeleting && (
                <Button kind="danger" label="Obriši nalog" onPress={() => setIsDeleting(true)} />
              )}
            </>
          );
        }}
      </QueryView>
      {isDeleting && (
        <>
          <Notice kind="warning">
            Brišu se nalog, ljubimci, slike i celo kretanje. Pre toga vas zovemo da potvrdimo i
            dogovorimo povraćaj ogrlice. Do tada praćenje i alarmi rade.
          </Notice>
          <Field
            label="Vaša lozinka"
            password
            value={password}
            onChangeText={setPassword}
            autoComplete="current-password"
            textContentType="password"
            error={fieldErrors(askDeletion.error).password}
          />
          {askDeletion.isError && <Notice kind="error">{errorText(askDeletion.error)}</Notice>}
          <Button
            kind="danger"
            label="Zatraži brisanje"
            busy={askDeletion.isPending}
            onPress={() => askDeletion.mutate()}
          />
          <Button
            kind="secondary"
            label="Odustani"
            onPress={() => {
              setIsDeleting(false);
              setPassword('');
              askDeletion.reset();
            }}
          />
        </>
      )}
      <Button
        kind="link"
        label="Politika privatnosti"
        onPress={() => void Linking.openURL(pageUrl('/privatnost'))}
      />
    </Card>
  );
}
