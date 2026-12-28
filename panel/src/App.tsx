import { errorText } from '@pet-tracker/api-client';
import { LoaderCircle } from 'lucide-react';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useMe } from './auth';
import { Shell } from './components/Shell';
import { Button, FullPage, Notice } from './components/ui';
import { ContractPage } from './components/PetTracking';
import { VetServicePage } from './components/VetServices';
import { liveFeed } from './live';
import { ADMIN_PAGES, PAGES, type Page } from './navigation';
import { AcceptInvitationPage } from './pages/AcceptInvitationPage';
import { ClinicPage, ClinicsPage, NewClinicPage } from './pages/ClinicsPages';
import {
  AssignPage,
  CollarPage,
  CollarsPage,
  DevicePage,
  DevicesPage,
  EditDevicePage,
  NewDevicePage,
  ReturnDevicePage,
} from './pages/EquipmentPages';
import { AlarmPage, AlarmsPage } from './pages/AlarmsPages';
import { DutyPage, NewShiftPage, ShiftPage } from './pages/DutyPages';
import { HistoryPage } from './pages/HistoryPage';
import { LiveMapPage } from './pages/LiveMapPage';
import { LostPage } from './pages/LostPage';
import { LoginPage } from './pages/LoginPage';
import { EditOwnerPage, NewOwnerPage, OwnerPage, OwnersPage } from './pages/OwnersPages';
import { EditPetPage, NewPetPage, PetPage, PetsPage } from './pages/PetsPages';
import { PausePage } from './pages/PausePage';
import { PerimeterPage } from './pages/PerimeterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { TasksPage } from './pages/TasksPage';
import { NewUserPage, UserPage, UsersPage } from './pages/UsersPages';

export function App() {
  const me = useMe();
  const loggedOut = me.data === null;
  // The next user must not see even for a moment what this one saw.
  useEffect(() => {
    if (loggedOut) liveFeed.clear();
  }, [loggedOut]);

  if (me.isPending) {
    return (
      <FullPage>
        <LoaderCircle
          role="status"
          aria-label="Učitavanje"
          className="text-primary size-8 animate-spin motion-reduce:animate-none"
        />
      </FullPage>
    );
  }
  // Not the login page: the user may well be logged in while the server is unreachable.
  if (me.data === undefined) {
    return (
      <FullPage>
        <div className="flex max-w-sm flex-col gap-4">
          <Notice kind="error">{errorText(me.error)}</Notice>
          <Button type="button" busy={me.isFetching} onClick={() => me.refetch()}>
            Pokušaj ponovo
          </Button>
        </div>
      </FullPage>
    );
  }
  if (me.data === null) {
    return (
      <Routes>
        <Route path="/prijava" element={<LoginPage />} />
        <Route path="/zaboravljena-lozinka" element={<ResetPasswordPage />} />
        <Route path="/pozivnica" element={<AcceptInvitationPage />} />
        <Route path="*" element={<Navigate to="/prijava" replace />} />
      </Routes>
    );
  }
  const pages = me.data.role === 'ADMIN' ? [...PAGES, ...ADMIN_PAGES] : PAGES;
  return (
    <Routes>
      <Route element={<Shell user={me.data} />}>
        {pages
          .filter((page) => page.phase)
          .map((page) => (
            <Route key={page.path} path={page.path} element={<EmptyPage page={page} />} />
          ))}
        <Route path="/" element={<LiveMapPage />} />
        <Route path="/alarmi" element={<AlarmsPage />} />
        <Route path="/alarmi/:id" element={<AlarmPage />} />
        <Route path="/ljubimci" element={<PetsPage />} />
        <Route path="/ljubimci/novi" element={<NewPetPage />} />
        <Route path="/ljubimci/:id" element={<PetPage />} />
        <Route path="/ljubimci/:id/izmena" element={<EditPetPage />} />
        <Route path="/ljubimci/:id/usluge/:serviceId" element={<VetServicePage />} />
        <Route path="/ljubimci/:id/perimetar" element={<PerimeterPage />} />
        <Route path="/ljubimci/:id/pauza" element={<PausePage />} />
        <Route path="/ljubimci/:id/nestanak" element={<LostPage />} />
        <Route path="/ljubimci/:id/istorija" element={<HistoryPage />} />
        <Route path="/ljubimci/:id/ugovori/:contractId" element={<ContractPage />} />
        <Route path="/oprema" element={<DevicesPage />} />
        <Route path="/oprema/uredjaji/:id" element={<DevicePage />} />
        <Route path="/oprema/ogrlice" element={<CollarsPage />} />
        <Route path="/oprema/ogrlice/:id" element={<CollarPage />} />
        <Route path="/vlasnici" element={<OwnersPage />} />
        <Route path="/vlasnici/novi" element={<NewOwnerPage />} />
        <Route path="/vlasnici/:id" element={<OwnerPage />} />
        <Route path="/vlasnici/:id/izmena" element={<EditOwnerPage />} />
        <Route path="/veterinari" element={<ClinicsPage />} />
        <Route path="/veterinari/nova" element={<NewClinicPage />} />
        <Route path="/veterinari/:id" element={<ClinicPage />} />
        <Route path="/zadaci" element={<TasksPage />} />
        <Route path="/dezurstva" element={<DutyPage />} />
        {me.data.role === 'ADMIN' && (
          <>
            <Route path="/oprema/uredjaji/novi" element={<NewDevicePage />} />
            <Route path="/oprema/uredjaji/:id/izmena" element={<EditDevicePage />} />
            <Route path="/oprema/uredjaji/:id/povracaj" element={<ReturnDevicePage />} />
            <Route path="/oprema/zaduzenje" element={<AssignPage />} />
            <Route path="/dezurstva/novo" element={<NewShiftPage />} />
            <Route path="/dezurstva/:id" element={<ShiftPage />} />
            <Route path="/korisnici" element={<UsersPage />} />
            <Route path="/korisnici/novi" element={<NewUserPage />} />
            <Route path="/korisnici/:id" element={<UserPage />} />
          </>
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function EmptyPage({ page: { label, icon: Icon, phase } }: { page: Page }) {
  return (
    <div className="grid min-h-full place-items-center p-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <Icon aria-hidden className="text-text-muted size-12" />
        <h1 className="text-2xl font-semibold">{label}</h1>
        <p className="text-text-muted">Ovaj ekran stiže u fazi {phase}.</p>
      </div>
    </div>
  );
}
