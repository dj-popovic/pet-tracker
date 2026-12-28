import { errorText, type PetOut, type VetServiceOut } from '@pet-tracker/api-client';
import {
  COLLAR_TYPE,
  describePet,
  formatAgo,
  formatDate,
  formatDateTime,
  PET_STATUS,
  PHOTO_KIND,
  reminders,
  VET_SERVICE,
} from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Camera, ChevronRight, Images, Plus } from 'lucide-react-native';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { photoSource } from '@/api';
import { CameraRefused, pickPhoto, sendPhoto, type PhotoFrom } from '@/photos';
import { useLive } from '@/live';
import { usePet, useVetServices } from '@/queries';
import { Button, Notice, Txt } from './components';
import { LostReport } from './LostReport';
import { Card, Detail, Page, QueryView } from './page';
import { PetPicture } from './PetPicture';
import { space, useColors } from './theme';

export function PetDetails({ id }: { id: string }) {
  const pet = usePet(id);
  const services = useVetServices(id);
  const router = useRouter();
  const { pets, now } = useLive();
  return (
    <QueryView query={pet}>
      {(data) => {
        const due = services.data ? reminders(data, services.data.items) : [];
        // The live data knows first that somebody has reported it.
        const status = pets?.find(({ pet_id }) => pet_id === id)?.status ?? data.status;
        const primary = data.photos.find(({ is_primary }) => is_primary);
        return (
          <Page onRefresh={() => Promise.all([pet.refetch(), services.refetch()])}>
            <View style={styles.header}>
              <PetPicture path={primary?.thumb_url} size={112} />
              <Txt variant="title">{data.name}</Txt>
              {status !== 'ACTIVE' && <Txt>{PET_STATUS[status]}</Txt>}
            </View>
            {due.map(({ id: key, text, overdue }) => (
              <Notice key={key} kind={overdue ? 'error' : 'warning'}>
                {text}
              </Notice>
            ))}
            <Button label="Izmeni podatke" onPress={() => router.push(`/pet/${id}/edit`)} />
            <Collar petId={id} />
            <LostReport pet={{ id, name: data.name, status }} now={now} />
            <Photos pet={data} />
            {describePet(data).map(({ title, rows }) => (
              <Card key={title} title={title}>
                {rows.map((row) => (
                  <Detail key={row.label} {...row} />
                ))}
              </Card>
            ))}
            <Card title="Veterinarske usluge">
              <QueryView query={services}>
                {({ items }) =>
                  items.length ? (
                    items.map((service) => (
                      <Service
                        key={service.id}
                        service={service}
                        onPress={() => router.push(`/pet/${id}/service/${service.id}`)}
                      />
                    ))
                  ) : (
                    <Txt>Još nema upisanih usluga.</Txt>
                  )
                }
              </QueryView>
              <Button
                kind="secondary"
                icon={Plus}
                label="Dodaj uslugu"
                onPress={() => router.push(`/pet/${id}/service/new`)}
              />
            </Card>
          </Page>
        );
      }}
    </QueryView>
  );
}

function Collar({ petId }: { petId: string }) {
  const { pets, now } = useLive();
  const live = pets?.find(({ pet_id }) => pet_id === petId);
  if (!pets) return null;
  const { collar_type, battery_percent, last_seen_at } = live?.device ?? {};
  return (
    <Card title="Ogrlica">
      {live ? (
        <>
          {collar_type && <Detail label="Vrsta" value={COLLAR_TYPE[collar_type]} />}
          {typeof battery_percent === 'number' && (
            <Detail label="Baterija" value={`${battery_percent}%`} />
          )}
          <Detail
            label="Poslednji put se javila"
            value={
              last_seen_at
                ? `${formatAgo(last_seen_at, now)} (${formatDateTime(last_seen_at)})`
                : 'Još nijednom'
            }
          />
        </>
      ) : (
        <Txt>Ljubimac trenutno ne nosi ogrlicu.</Txt>
      )}
    </Card>
  );
}

function Photos({ pet }: { pet: PetOut }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: async (from: PhotoFrom) => {
      const photo = await pickPhoto(from);
      if (photo) await sendPhoto(pet.id, photo);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['pets'] }),
  });
  return (
    <Card title="Slike">
      {!pet.photos.some(({ kind }) => kind === 'FULL_BODY') && (
        <Notice kind="warning">
          Dodajte sliku cele životinje i označite je. Potrebna je pre aktiviranja praćenja.
        </Notice>
      )}
      {pet.photos.length > 0 && (
        <ScrollView horizontal contentContainerStyle={styles.photos}>
          {pet.photos.map((photo) => (
            <Pressable
              key={photo.id}
              accessibilityRole="button"
              accessibilityLabel={`Otvori sliku: ${photo.kind ? PHOTO_KIND[photo.kind] : 'bez oznake'}`}
              onPress={() => router.push(`/pet/${pet.id}/photo/${photo.id}`)}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Image source={photoSource(photo.thumb_url)} style={styles.photo} />
              <Txt variant="note" style={styles.caption}>
                {photo.kind ? PHOTO_KIND[photo.kind] : 'Bez oznake'}
              </Txt>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {add.isError && (
        <Notice kind="error">
          {add.error instanceof CameraRefused
            ? 'Aplikacija nema dozvolu za kameru. Uključite je u podešavanjima telefona.'
            : errorText(add.error)}
        </Notice>
      )}
      <View style={styles.buttons}>
        <View style={styles.fill}>
          <Button
            kind="secondary"
            icon={Camera}
            label="Slikaj"
            busy={add.isPending && add.variables === 'camera'}
            onPress={() => add.mutate('camera')}
          />
        </View>
        <View style={styles.fill}>
          <Button
            kind="secondary"
            icon={Images}
            label="Iz galerije"
            busy={add.isPending && add.variables === 'library'}
            onPress={() => add.mutate('library')}
          />
        </View>
      </View>
    </Card>
  );
}

function Service({ service, onPress }: { service: VetServiceOut; onPress: () => void }) {
  const colors = useColors();
  const { type, performed_at, next_due_at, clinic, description } = service;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.service,
        { borderBottomColor: colors.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.fill}>
        <Txt variant="label">{VET_SERVICE[type]}</Txt>
        <Txt variant="note">
          {[formatDate(performed_at), clinic?.name].filter(Boolean).join(', ')}
        </Txt>
        {next_due_at && <Txt variant="note">Sledeći put: {formatDate(next_due_at)}</Txt>}
        {description && <Txt variant="note">{description}</Txt>}
      </View>
      <ChevronRight size={24} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: space.sm },
  photos: { gap: space.sm + 4 },
  photo: { width: 128, height: 128, borderRadius: 12 },
  caption: { width: 128, marginTop: space.xs },
  buttons: { flexDirection: 'row', gap: space.sm },
  fill: { flex: 1 },
  pressed: { opacity: 0.7 },
  service: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.sm,
    borderBottomWidth: 1,
  },
});
