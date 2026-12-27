import {
  deletePhoto,
  errorText,
  unwrap,
  updatePhoto,
  uploadPhoto,
  type PetOut,
  type PhotoKind,
  type PhotoOut,
} from '@pet-tracker/api-client';
import { options, PHOTO_KIND } from '@pet-tracker/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, LoaderCircle, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Card, ConfirmDialog, Notice } from './ui';

export function Photos({ pet }: { pet: PetOut }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['pets'] });
  const upload = useMutation({
    mutationFn: (file: File) => unwrap(uploadPhoto({ path: { pet_id: pet.id }, body: { file } })),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; kind?: PhotoKind | null; is_primary?: true }) =>
      unwrap(updatePhoto({ path: { pet_id: pet.id, photo_id: id }, body })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(deletePhoto({ path: { pet_id: pet.id, photo_id: id } })),
    onSuccess: async () => {
      await refresh();
      setDeleting(null);
    },
  });
  const [deleting, setDeleting] = useState<PhotoOut | null>(null);
  const error = upload.error ?? update.error;

  return (
    <Card
      title="Slike"
      actions={
        <label className="border-control-border has-focus-visible:outline-primary flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-4 font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
          {upload.isPending ? (
            <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
          ) : (
            <ImagePlus aria-hidden className="size-5" />
          )}
          {upload.isPending ? 'Slanje…' : 'Dodaj sliku'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={upload.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // So that the same file can be chosen again after an error.
              event.target.value = '';
              if (file) upload.mutate(file);
            }}
          />
        </label>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Notice kind="error">{errorText(error)}</Notice>}
        {!pet.photos.some(({ kind }) => kind === 'FULL_BODY') && (
          <Notice kind="warning">Pre aktiviranja praćenja potrebna je slika cele životinje.</Notice>
        )}
        {pet.photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {pet.photos.map((photo) => (
              <li key={photo.id} className="flex flex-col gap-2">
                <a href={photo.url} target="_blank" rel="noreferrer">
                  <img
                    src={photo.thumb_url}
                    alt={photo.kind ? `${pet.name}: ${PHOTO_KIND[photo.kind]}` : pet.name}
                    className="bg-background aspect-square w-full rounded-xl object-cover"
                  />
                </a>
                <select
                  aria-label="Šta je na slici"
                  value={photo.kind ?? ''}
                  disabled={update.isPending}
                  onChange={(event) =>
                    update.mutate({
                      id: photo.id,
                      kind: (event.target.value || null) as PhotoKind | null,
                    })
                  }
                  className="border-control-border bg-surface h-11 rounded-lg border px-2"
                >
                  <option value="">Bez oznake</option>
                  {options(PHOTO_KIND).map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between">
                  {photo.is_primary ? (
                    <span className="flex min-h-11 items-center gap-1.5 px-1 font-medium">
                      <Star aria-hidden className="size-4 fill-current" /> Glavna
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ id: photo.id, is_primary: true })}
                      className="text-primary min-h-11 px-1 font-medium"
                    >
                      Postavi kao glavnu
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Obriši sliku"
                    title="Obriši sliku"
                    onClick={() => setDeleting(photo)}
                    className="text-danger hover:bg-background grid size-11 shrink-0 place-items-center rounded-lg"
                  >
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          title="Obrisati ovu sliku?"
          confirm="Obriši sliku"
          cancel="Zadrži sliku"
          busy={remove.isPending}
          error={remove.isError ? errorText(remove.error) : undefined}
          onConfirm={() => remove.mutate(deleting.id)}
          onClose={() => {
            remove.reset();
            setDeleting(null);
          }}
        >
          Slika se briše trajno.
        </ConfirmDialog>
      )}
    </Card>
  );
}
