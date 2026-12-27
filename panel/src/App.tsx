import { errorText } from '@pet-tracker/api-client';
import { LoaderCircle } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router';
import { useMe } from './auth';
import { Shell } from './components/Shell';
import { Button, FullPage, Notice } from './components/ui';
import { ADMIN_PAGES, PAGES, type Page } from './navigation';
import { LoginPage } from './pages/LoginPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';

export function App() {
  const me = useMe();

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
        <Route path="*" element={<Navigate to="/prijava" replace />} />
      </Routes>
    );
  }
  const pages = me.data.role === 'ADMIN' ? [...PAGES, ...ADMIN_PAGES] : PAGES;
  return (
    <Routes>
      <Route element={<Shell user={me.data} />}>
        {pages.map((page) => (
          <Route key={page.path} path={page.path} element={<EmptyPage page={page} />} />
        ))}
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
