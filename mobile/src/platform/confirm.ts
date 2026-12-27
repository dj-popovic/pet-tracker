import { Alert } from 'react-native';

type Question = { title: string; message: string; confirm: string; cancel: string };

/** Asks before something that cannot be undone. */
export function confirm({ title, message, confirm: yes, cancel }: Question): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: yes, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
