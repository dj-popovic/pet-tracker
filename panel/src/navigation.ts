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

/** `phase` marks a screen that is not built yet. */
export type Page = { path: string; label: string; icon: LucideIcon; phase?: number };

export const PAGES: Page[] = [
  { path: '/', label: 'Mapa uživo', icon: Map, phase: 3 },
  { path: '/alarmi', label: 'Alarmi', icon: Siren, phase: 4 },
  { path: '/ljubimci', label: 'Ljubimci', icon: PawPrint },
  { path: '/vlasnici', label: 'Vlasnici', icon: Users },
  { path: '/oprema', label: 'Uređaji i ogrlice', icon: Radio, phase: 3 },
  { path: '/veterinari', label: 'Veterinarske stanice', icon: Building2 },
  { path: '/zadaci', label: 'Zadaci', icon: ClipboardList },
  { path: '/dezurstva', label: 'Dežurstva', icon: CalendarClock, phase: 6 },
];

/** Hidden from operators here. The server refuses them as well. */
export const ADMIN_PAGES: Page[] = [
  { path: '/korisnici', label: 'Korisnici', icon: UserCog },
  { path: '/podesavanja', label: 'Podešavanja', icon: Settings, phase: 4 },
  { path: '/audit-log', label: 'Audit log', icon: ScrollText, phase: 7 },
];
