import { Phone } from 'lucide-react-native';
import { useState } from 'react';
import { Linking } from 'react-native';
import { Button, Notice } from './components';

/** Opens the phone with the number already typed. */
export function CallButton({
  phone,
  label,
  kind,
}: {
  phone: string;
  label: string;
  kind?: 'secondary';
}) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Button
        kind={kind}
        icon={Phone}
        label={label}
        onPress={() => {
          setFailed(false);
          Linking.openURL(`tel:${phone}`).catch(() => setFailed(true));
        }}
      />
      {failed && <Notice kind="error">{`Ovaj uređaj ne može da pozove ${phone}.`}</Notice>}
    </>
  );
}
