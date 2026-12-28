import type { PetListItem, PetStatus } from '@pet-tracker/api-client';
import { PET_STATUS, SPECIES } from '@pet-tracker/domain';
import type { Column } from '../components/List';
import { PetPicture } from '../components/PetPicture';
import { Badge, type Tone } from '../components/ui';

export const STATUS_TONE: Record<PetStatus, Tone> = {
  ACTIVE: 'success',
  INACTIVE: 'neutral',
  LOST: 'danger',
  DECEASED: 'neutral',
};

export const PET_COLUMNS: Column<PetListItem>[] = [
  {
    title: 'Ime',
    cell: (pet) => (
      <span className="flex items-center gap-3">
        <PetPicture url={pet.photo?.thumb_url} />
        {pet.name}
      </span>
    ),
  },
  {
    title: 'Vrsta i rasa',
    cell: (pet) => [SPECIES[pet.species], pet.breed].filter(Boolean).join(', '),
  },
  { title: 'Vlasnik', cell: ({ owner }) => `${owner.first_name} ${owner.last_name}` },
  { title: 'Mikročip', cell: (pet) => pet.microchip_number ?? 'Nema' },
  {
    title: 'Status',
    cell: ({ status }) => <Badge tone={STATUS_TONE[status]}>{PET_STATUS[status]}</Badge>,
  },
];
