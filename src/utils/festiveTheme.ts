export type HolidayThemeId = 'natal' | 'tahun_baru' | 'imlek' | 'idul_fitri' | 'default';

export interface HolidayThemeMeta {
  id: HolidayThemeId;
  label: string;
  shortLabel: string;
  greeting: string;
  accentHex: string;
  secondaryHex: string;
  surfaceTintHex: string;
  canvasBgHex: string;
  hasSnowButtons: boolean;
  ambientMode: 'snow' | 'sparkle' | 'lantern' | 'crescent' | 'none';
}

export const HOLIDAY_THEMES: HolidayThemeMeta[] = [
  {
    id: 'natal',
    label: 'Natal & Salju',
    shortLabel: 'Natal',
    greeting: 'Edisi Spesial Natal · Musim Dingin',
    accentHex: '#EF4444',
    secondaryHex: '#FBBF24',
    surfaceTintHex: '#0F1E1A',
    canvasBgHex: '#081311',
    hasSnowButtons: true,
    ambientMode: 'snow',
  },
  {
    id: 'tahun_baru',
    label: 'Tahun Baru',
    shortLabel: 'Tahun Baru',
    greeting: 'Edisi Tahun Baru · Kembang Api Emas',
    accentHex: '#F59E0B',
    secondaryHex: '#38BDF8',
    surfaceTintHex: '#0E172B',
    canvasBgHex: '#070C18',
    hasSnowButtons: false,
    ambientMode: 'sparkle',
  },
  {
    id: 'imlek',
    label: 'Tahun Baru Imlek',
    shortLabel: 'Imlek',
    greeting: 'Edisi Imlek · Lentera & Keberuntungan',
    accentHex: '#DC2626',
    secondaryHex: '#FACC15',
    surfaceTintHex: '#1F0D10',
    canvasBgHex: '#130709',
    hasSnowButtons: false,
    ambientMode: 'lantern',
  },
  {
    id: 'idul_fitri',
    label: 'Idul Fitri',
    shortLabel: 'Idul Fitri',
    greeting: 'Edisi Idul Fitri · Cahaya Kemenangan',
    accentHex: '#10B981',
    secondaryHex: '#EAB308',
    surfaceTintHex: '#0B1D17',
    canvasBgHex: '#06120E',
    hasSnowButtons: false,
    ambientMode: 'crescent',
  },
  {
    id: 'default',
    label: 'Terminal Standar',
    shortLabel: 'Standar',
    greeting: 'Tema Terminal Standar',
    accentHex: '#2DE2B1',
    secondaryHex: '#7C5CFF',
    surfaceTintHex: '#111A2E',
    canvasBgHex: '#0B1220',
    hasSnowButtons: false,
    ambientMode: 'none',
  },
];

export const HOLIDAY_THEME_MAP: Record<HolidayThemeId, HolidayThemeMeta> = {
  natal: HOLIDAY_THEMES[0],
  tahun_baru: HOLIDAY_THEMES[1],
  imlek: HOLIDAY_THEMES[2],
  idul_fitri: HOLIDAY_THEMES[3],
  default: HOLIDAY_THEMES[4],
};

export const STORAGE_HOLIDAY_THEME_KEY = 'quenvora_holiday_theme_v1';
export const STORAGE_HOLIDAY_AMBIENT_KEY = 'quenvora_holiday_ambient_v1';

export function readStoredHolidayTheme(): HolidayThemeId {
  try {
    const raw = localStorage.getItem(STORAGE_HOLIDAY_THEME_KEY) as HolidayThemeId | null;
    if (raw && raw in HOLIDAY_THEME_MAP) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'natal';
}

export function writeStoredHolidayTheme(theme: HolidayThemeId): void {
  try {
    localStorage.setItem(STORAGE_HOLIDAY_THEME_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}

export function readStoredHolidayAmbientEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_HOLIDAY_AMBIENT_KEY);
    if (raw === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return true;
}

export function writeStoredHolidayAmbientEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_HOLIDAY_AMBIENT_KEY, String(enabled));
  } catch {
    // Ignore storage access errors
  }
}

export function applyHolidayThemeToDocument(theme: HolidayThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-holiday-theme', theme);
}
