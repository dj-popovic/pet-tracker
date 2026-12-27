import { listOwners, unwrap, type OwnerOut } from '@pet-tracker/api-client';
import { AccountBadge } from '../components/Invitation';
import type { Column } from '../components/List';

export const loadOwners = (query: { q?: string; limit: number; offset: number }) =>
  unwrap(listOwners({ query }));

export const OWNER_COLUMNS: Column<OwnerOut>[] = [
  { title: 'Ime i prezime', cell: (o) => `${o.first_name} ${o.last_name}` },
  { title: 'Telefon', cell: (o) => o.phone },
  { title: 'Email', cell: (o) => o.email },
  { title: 'Mesto', cell: (o) => o.city },
  { title: 'Nalog', cell: (o) => <AccountBadge {...o} /> },
];
