import {
  Building2,
  CalendarClock,
  ClipboardList,
  Map,
  PawPrint,
  Radio,
  ScrollText,
  Settings,
  Siren,
  Users,
  UserCog,
  type LucideIcon,
} from 'lucide-react';

export type Page = { path: string; label: string; icon: LucideIcon };

export const PAGES: Page[] = [
  { path: '/', label: 'Mapa uživo', icon: Map },
  { path: '/alarmi', label: 'Alarmi', icon: Siren },
  { path: '/ljubimci', label: 'Ljubimci', icon: PawPrint },
  { path: '/vlasnici', label: 'Vlasnici', icon: Users },
  { path: '/oprema', label: 'Uređaji i ogrlice', icon: Radio },
  { path: '/veterinari', label: 'Veterinarske stanice', icon: Building2 },
  { path: '/zadaci', label: 'Zadaci', icon: ClipboardList },
  { path: '/dezurstva', label: 'Dežurstva', icon: CalendarClock },
];

/** Hidden from operators here. The server refuses them as well. */
export const ADMIN_PAGES: Page[] = [
  { path: '/korisnici', label: 'Korisnici', icon: UserCog },
  { path: '/podesavanja', label: 'Podešavanja', icon: Settings },
  { path: '/audit-log', label: 'Audit log', icon: ScrollText },
];
