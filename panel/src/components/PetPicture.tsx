import { PawPrint } from 'lucide-react';

/** The name is always next to it, so a screen reader skips the picture. */
export function PetPicture({ url, large = false }: { url?: string; large?: boolean }) {
  const size = large ? 'size-16' : 'size-10';
  return url ? (
    <img src={url} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
  ) : (
    <span
      className={`bg-background text-text-muted grid ${size} shrink-0 place-items-center rounded-full`}
    >
      <PawPrint aria-hidden className={large ? 'size-8' : 'size-5'} />
    </span>
  );
}
