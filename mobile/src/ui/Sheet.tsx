import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Txt } from './components';
import { space, useColors } from './theme';

/** A page over the page, with a title and a way out. */
export function Sheet({
  title,
  visible,
  onClose,
  children,
}: {
  title: string;
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Txt variant="heading" accessibilityRole="header" style={styles.fill}>
            {title}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zatvori"
            onPress={onClose}
            style={styles.close}
          >
            <X size={24} color={colors.text} />
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md },
  close: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
});
