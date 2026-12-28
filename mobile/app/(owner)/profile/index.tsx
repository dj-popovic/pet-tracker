import { useRouter } from 'expo-router';
import { useMyContact } from '@/queries';
import { AccountScreen } from '@/ui/AccountScreen';
import { Button, Notice } from '@/ui/components';
import { MyDataCard } from '@/ui/MyDataCard';
import { NotificationsCard } from '@/ui/NotificationsCard';
import { Card, Detail, QueryView } from '@/ui/page';

export default function ProfileScreen() {
  const contact = useMyContact();
  const router = useRouter();
  return (
    <AccountScreen>
      <NotificationsCard />
      <QueryView query={contact}>
        {(data) =>
          data && (
            <>
              <Card title="Adresa">
                <Detail
                  label="Ulica i broj, mesto"
                  value={[data.address, data.postal_code, data.city].filter(Boolean).join(', ')}
                />
              </Card>
              <Card title="Rezervni kontakt">
                {data.backup_contact_name && (
                  <Detail label="Ime i prezime" value={data.backup_contact_name} />
                )}
                {data.backup_contact_phone ? (
                  <Detail label="Telefon" value={data.backup_contact_phone} />
                ) : (
                  <Notice kind="warning">
                    Dodajte osobu koju zovemo ako se ne javite na alarm.
                  </Notice>
                )}
              </Card>
              <Button label="Izmeni podatke" onPress={() => router.push('/profile/edit')} />
            </>
          )
        }
      </QueryView>
      <MyDataCard />
    </AccountScreen>
  );
}
