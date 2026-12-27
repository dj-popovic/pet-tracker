import { dark, light, type Palette } from '@pet-tracker/design-tokens';
import { useColorScheme } from 'react-native';

export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/** 4/8 rhythm. */
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;
