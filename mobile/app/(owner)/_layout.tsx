import { CircleUser, History, House, PawPrint } from 'lucide-react-native';
import { TabsLayout, type Tab } from '@/ui/TabsLayout';

const TABS: Tab[] = [
  { name: 'home', title: 'Početna', icon: House },
  { name: 'history', title: 'Istorija', icon: History },
  { name: 'pet', title: 'Ljubimac', icon: PawPrint },
  { name: 'profile', title: 'Profil', icon: CircleUser },
];

// The tab that opens first.
export const unstable_settings = { anchor: 'home' };

export default function OwnerLayout() {
  return <TabsLayout tabs={TABS} />;
}
