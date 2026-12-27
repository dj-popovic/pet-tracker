import {
  deletePhoto,
  errorText,
  updatePhoto,
  type PhotoKind,
  type PhotoPatch,
} from '@pet-tracker/api-client';
import { options, PHOTO_KIND } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ImageOff } from 'lucide-react-native';
import { Image, StyleSheet } from 'react-native';
import { photoSource } from '@/api';
import { confirm } from '@/platform/confirm';
import { usePet } from '@/queries';
import { session } from '@/session';
import { Button, Notice, Txt } from '@/ui/components';
import { EmptyState, Page, QueryView } from '@/ui/page';
import { SelectField } from '@/ui/SelectField';

export default function PhotoScreen() {
  const { id, photoId } = useLocalSearchParams<{ id: string; photoId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const pet = usePet(id);
  const path = { pet_id: id, photo_id: photoId };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['pets'] });
  const update = useMutation({
    mutationFn: (body: PhotoPatch) =>
      session.request((auth) => updatePhoto({ ...auth, path, body })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => session.request((auth) => deletePhoto({ ...auth, path })),
    onSuccess: () => {
      router.back();
      return refresh();
    },
  });
  const error = update.error ?? remove.error;

  const askAndRemove = async () => {
    const yes = await confirm({
      title: 'Obrisati ovu sliku?',
      message: 'Slika se briše trajno.',
      confirm: 'Obriši sliku',
      cancel: 'Zadrži sliku',
    });
    if (yes) remove.mutate();
  };

  return (
    <QueryView query={pet}>
      {({ name, photos }) => {
        const photo = photos.find((item) => item.id === photoId);
        if (!photo) return <EmptyState icon={ImageOff}>Ova slika više ne postoji.</EmptyState>;
        return (
          <Page>
            <Image
              source={photoSource(photo.url)}
              accessibilityLabel={photo.kind ? `${name}: ${PHOTO_KIND[photo.kind]}` : name}
              resizeMode="contain"
              style={styles.photo}
            />
            {error && <Notice kind="error">{errorText(error)}</Notice>}
            <SelectField
              label="Šta je na slici"
              value={photo.kind ?? ''}
              options={options(PHOTO_KIND)}
              emptyLabel="Bez oznake"
              onChange={(kind) => update.mutate({ kind: (kind || null) as PhotoKind | null })}
            />
            {photo.is_primary ? (
              <Txt variant="note">Ovo je glavna slika ljubimca.</Txt>
            ) : (
              <Button
                kind="secondary"
                label="Postavi kao glavnu"
                busy={update.isPending}
                onPress={() => update.mutate({ is_primary: true })}
              />
            )}
            <Button
              kind="danger"
              label="Obriši sliku"
              busy={remove.isPending}
              onPress={() => void askAndRemove()}
            />
          </Page>
        );
      }}
    </QueryView>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', aspectRatio: 1, borderRadius: 16 },
});
