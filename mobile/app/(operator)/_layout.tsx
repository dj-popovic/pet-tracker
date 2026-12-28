import { CalendarClock, CircleUser, Map, Siren } from 'lucide-react-native';
import { TabsLayout, type Tab } from '@/ui/TabsLayout';

const TABS: Tab[] = [
  { name: 'alarms', title: 'Alarmi', icon: Siren },
  { name: 'live-map', title: 'Mapa', icon: Map, nested: true },
  { name: 'duty', title: 'Dežurstvo', icon: CalendarClock },
  { name: 'account', title: 'Nalog', icon: CircleUser },
];

// The tab that opens first.
export const unstable_settings = { anchor: 'alarms' };

export default function OperatorLayout() {
  return <TabsLayout tabs={TABS} />;
}
