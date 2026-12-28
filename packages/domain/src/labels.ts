import type {
  CollarType,
  ContractStatus,
  EquipmentStatus,
  InvitationStatus,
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
