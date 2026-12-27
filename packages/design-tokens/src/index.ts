/** Colors shared by the mobile app and the panel. See docs/DIZAJN.md. */
export type Palette = {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  /** Dividers. For the outline of a control use `controlBorder`. */
  border: string;
  controlBorder: string;
  primary: string;
  onPrimary: string;
  /** Errors and alarms only. */
  danger: string;
  dangerSurface: string;
  statusInside: string;
  statusChecking: string;
  statusOutside: string;
  statusWalk: string;
  statusOffline: string;
};

export const light: Palette = {
  background: '#F5F7FA',
  surface: '#FFFFFF',
  text: '#0F172A',
  textMuted: '#475569',
  border: '#D5DCE5',
  controlBorder: '#64748B',
  primary: '#1D4ED8',
  onPrimary: '#FFFFFF',
  danger: '#B91C1C',
  dangerSurface: '#FEF2F2',
  statusInside: '#15703A',
  statusChecking: '#8F5600',
  statusOutside: '#B91C1C',
  statusWalk: '#1D4ED8',
  statusOffline: '#475569',
};

export const dark: Palette = {
  background: '#0B1220',
  surface: '#151E2E',
  text: '#F1F5F9',
  textMuted: '#A9B6C8',
  border: '#2B384C',
  controlBorder: '#7C8BA1',
  primary: '#8AB4FF',
  onPrimary: '#0B1220',
  danger: '#FCA5A5',
  dangerSurface: '#3B1219',
  statusInside: '#4ADE80',
  statusChecking: '#FACC15',
  statusOutside: '#FCA5A5',
  statusWalk: '#8AB4FF',
  statusOffline: '#A9B6C8',
};
