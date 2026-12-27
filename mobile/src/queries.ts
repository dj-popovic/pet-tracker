import {
  getPetDetails,
  listClinics,
  listOwners,
  listPets,
  listVetServices,
} from '@pet-tracker/api-client';
import { useQuery } from '@tanstack/react-query';
import { session } from './session';

export function usePets() {
  return useQuery({
    queryKey: ['pets'],
    queryFn: () => session.request((options) => listPets({ ...options, query: { limit: 200 } })),
  });
}

export function usePet(id: string) {
  return useQuery({
    queryKey: ['pets', id],
    queryFn: () =>
      session.request((options) => getPetDetails({ ...options, path: { pet_id: id } })),
  });
}

export function useVetServices(petId: string) {
  return useQuery({
    queryKey: ['pets', petId, 'services'],
    queryFn: () =>
      session.request((options) =>
        listVetServices({ ...options, path: { pet_id: petId }, query: { limit: 200 } }),
      ),
  });
}

export function useClinics() {
  return useQuery({
    queryKey: ['clinics'],
    queryFn: () => session.request((options) => listClinics({ ...options, query: { limit: 200 } })),
  });
}

/** The contact data of the logged-in owner. An owner gets only their own record. */
export function useMyContact() {
  return useQuery({
    queryKey: ['contact'],
    queryFn: () => session.request((options) => listOwners(options)),
    select: ({ items }) => items[0] ?? null,
  });
}
