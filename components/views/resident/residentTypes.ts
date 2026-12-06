import type { Apartment, Building, Resident, Syndic } from '../../../types';

export type ResidentTab = 'overview' | 'voting' | 'maintenance' | 'chat' | 'providers';

export interface ResidentMembership {
  syndic: Syndic;
  building: Building;
  resident: Resident;
}

export interface ResidentPortalContext {
  activeSyndic?: Syndic;
  activeBuilding: Building;
  currentResident: Resident;
  currentApartment?: Apartment;
  myApartments: Apartment[];
}
