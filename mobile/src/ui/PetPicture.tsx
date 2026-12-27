import { PawPrint } from 'lucide-react-native';
import { Image, StyleSheet, View } from 'react-native';
import { photoSource } from '@/api';
import { useColors } from './theme';

/** The name is always next to it, so a screen reader skips the picture. */
export function PetPicture({ path, size }: { path?: string; size: number }) {
  const colors = useColors();
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (path) return <Image source={photoSource(path)} accessible={false} style={shape} />;
  return (
    <View style={[styles.empty, shape, { backgroundColor: colors.border }]}>
      <PawPrint size={size / 2} color={colors.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center' },
});
