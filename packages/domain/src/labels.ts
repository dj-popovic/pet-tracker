import type {
  AcknowledgedVia,
  AlarmEventType,
  AlarmResolution,
  AlarmSeverity,
  AlarmStatus,
  AlarmType,
  CollarType,
  ContractStatus,
  EquipmentStatus,
  InvitationStatus,
  LostKind,
  PauseReason,
  PetStatus,
  PhotoKind,
  PositionSource,
  ResidenceType,
  Role,
  Sex,
  Species,
  VetServiceType,
} from '@pet-tracker/api-client';

export const SPECIES: Record<Species, string> = { DOG: 'Pas', CAT: 'Mačka', OTHER: 'Drugo' };

export const SEX: Record<Sex, string> = { MALE: 'Mužjak', FEMALE: 'Ženka' };

export const RESIDENCE: Record<ResidenceType, string> = {
  APARTMENT: 'Stan',
  HOUSE_YARD: 'Kuća sa dvorištem',
  FARM: 'Seosko imanje',
  OTHER: 'Drugo',
};

export const PET_STATUS: Record<PetStatus, string> = {
  ACTIVE: 'Aktivan',
  INACTIVE: 'Neaktivan',
  LOST: 'Nestao',
  DECEASED: 'Uginuo',
};

export const PHOTO_KIND: Record<PhotoKind, string> = {
  FACE: 'Glava',
  FULL_BODY: 'Cela životinja',
  MARKS: 'Posebna obeležja',
};

export const VET_SERVICE: Record<VetServiceType, string> = {
  VACCINATION: 'Vakcinacija',
  CHECKUP: 'Pregled',
  DEWORMING: 'Čišćenje od parazita',
  FLEA_TICK: 'Zaštita od buva i krpelja',
  SURGERY: 'Operacija',
  GROOMING: 'Šišanje i nega',
  OTHER: 'Drugo',
};

export const ROLE: Record<Role, string> = {
  ADMIN: 'Administrator',
  OPERATOR: 'Operater',
  OWNER: 'Vlasnik',
};

export const ALARM_TYPE: Record<AlarmType, string> = {
  PERIMETER_EXIT: 'Izlazak iz perimetra',
  PET_REPORTED_LOST: 'Prijavljen nestanak',
  COLLAR_REMOVED: 'Skinuta ogrlica',
  DEVICE_OFFLINE: 'Ogrlica bez veze',
  WALK_OVERDUE: 'Šetnja traje predugo',
  LOW_BATTERY: 'Slaba baterija',
};

export const ALARM_SEVERITY: Record<AlarmSeverity, string> = {
  MEDIUM: 'Srednji',
  HIGH: 'Visok',
  CRITICAL: 'Kritičan',
};

export const ALARM_STATUS: Record<AlarmStatus, string> = {
  OPEN: 'Niko nije preuzeo',
  ACKNOWLEDGED: 'Preuzet',
  RESOLVED: 'Zatvoren',
};

export const ALARM_RESOLUTION: Record<AlarmResolution, string> = {
  RETURNED: 'Vratio se',
  FOUND: 'Pronađen',
  FALSE_ALARM: 'Lažni alarm',
  OWNER_WALK: 'Sa vlasnikom',
  STOLEN: 'Ukraden',
  OTHER: 'Drugo',
};

export const ACKNOWLEDGED_VIA: Record<AcknowledgedVia, string> = {
  APP: 'aplikacija',
  PANEL: 'panel',
  CALL: 'poziv',
};

export const ALARM_EVENT: Record<AlarmEventType, string> = {
  OPENED: 'Alarm otvoren',
  CONFIRMED: 'Izlazak potvrđen',
  ACKNOWLEDGED: 'Alarm preuzet',
  RETURNED: 'Vratio se u perimetar',
  LEFT_AGAIN: 'Ponovo izašao',
  NOTE: 'Beleška',
  RESOLVED: 'Alarm zatvoren',
  LOST_REPORTED: 'Prijavljen nestanak',
  RAISED: 'Alarm je postao ozbiljniji',
  PUSH_SENT: 'Poslato obaveštenje',
  SMS_SENT: 'Poslat SMS',
  CALL_STARTED: 'Automatski poziv',
  CALL_VOICEMAIL: 'Javila se govorna pošta',
  CALL_NO_ANSWER: 'Niko se nije javio na poziv',
  HELP_OFFERED: 'Vlasnik je pitan da li mu treba pomoć',
  HELP_NEEDED: 'Vlasnik traži pomoć',
  HANDED_OVER: 'Vlasnik nije odgovorio, alarm ide dežurnom operateru',
};

/** The other reasons mean nothing for such an alarm, and the server refuses them. */
const LOST_RESOLUTIONS: AlarmResolution[] = ['FOUND', 'FALSE_ALARM', 'OTHER'];

/** The reasons for closing an alarm of this type. */
export function resolutions(type: AlarmType): Option[] {
  const all = options(ALARM_RESOLUTION);
  if (type !== 'PET_REPORTED_LOST') return all;
  return all.filter(({ value }) => LOST_RESOLUTIONS.includes(value as AlarmResolution));
}

export const PAUSE_REASON: Record<PauseReason, string> = {
  WALK: 'Šetnja',
  TRANSPORT: 'Prevoz',
  VET: 'Veterinar',
  OTHER: 'Drugo',
};

export const LOST_KIND: Record<LostKind, string> = { LOST: 'Izgubljen', STOLEN: 'Ukraden' };

export const EQUIPMENT_STATUS: Record<EquipmentStatus, string> = {
  IN_STOCK: 'Na stanju',
  ASSIGNED: 'Zaduženo',
  IN_SERVICE: 'Na servisu',
  LOST: 'Izgubljeno',
  RETIRED: 'Otpisano',
};

export const COLLAR_TYPE: Record<CollarType, string> = {
  CLIP_ON: 'Uređaj koji se kači na ogrlicu',
  CAT_BREAKAWAY: 'Ogrlica za mačke sa sigurnosnom kopčom',
  WATERPROOF: 'Vodootporna ogrlica',
  REINFORCED: 'Ojačana ogrlica',
  HARNESS: 'Am',
};

export const CONTRACT_STATUS: Record<ContractStatus, string> = {
  ACTIVE: 'Aktivan',
  SUSPENDED: 'Obustavljen',
  ENDED: 'Završen',
};

/** Where an approximate place comes from. */
export const POSITION_SOURCE: Record<PositionSource, string> = {
  GPS: 'GPS',
  WIFI: 'Wi-Fi mreže u okolini',
  CELL: 'mobilna mreža',
};

export const INVITATION_STATUS: Record<InvitationStatus, string> = {
  NOT_INVITED: 'Pozivnica nije poslata',
  INVITED: 'Pozivnica poslata',
  EXPIRED: 'Pozivnica istekla',
  ACCEPTED: 'Nalog aktivan',
};

/** Turns one of the tables above into choices for a select. */
export function options(labels: Record<string, string>): Option[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

export type Option = { value: string; label: string };

/** "Da", "Ne", or a dash when nobody knows. */
export function yesNo(value: boolean | null): string {
  if (value === null) return '–';
  return value ? 'Da' : 'Ne';
}
