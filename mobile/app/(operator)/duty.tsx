import { CalendarClock } from 'lucide-react-native';
import { EmptyScreen } from '@/ui/components';

export default function DutyScreen() {
  return <EmptyScreen icon={CalendarClock} title="Moje dežurstvo" phase={6} />;
}
