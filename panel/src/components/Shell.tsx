import { errorText, type UserOut } from '@pet-tracker/api-client';
import { LogOut, PawPrint } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router';
import { useLogout } from '../auth';
import { ADMIN_PAGES, PAGES, type Page } from '../navigation';
import { AlarmBar } from './AlarmBar';
import { Notice } from './ui';

export function Shell({ user }: { user: UserOut }) {
  const logout = useLogout();
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const shown = useRef(pathname);
  const isBack = useNavigationType() === 'POP';
  // The content scrolls inside this element, so the browser does not start a new page at its top.
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (!isBack && main.current) main.current.scrollTop = 0;
  }, [pathname, isBack]);
  return (
    <div className="flex h-dvh">
      <a
        href="#sadrzaj"
        className="bg-surface text-primary sr-only p-3 focus:not-sr-only focus:absolute"
      >
        Pređi na sadržaj
      </a>
      <aside className="bg-surface border-border flex w-64 shrink-0 flex-col border-r">
        <div className="flex h-16 items-center gap-2 px-5 text-lg font-semibold">
          <PawPrint aria-hidden className="text-primary size-6" />
          Pet Tracker
        </div>
        <nav aria-label="Glavni meni" className="flex-1 overflow-y-auto px-3">
          <NavList pages={PAGES} />
          {user.role === 'ADMIN' && (
            <>
              <h2 className="text-text-muted px-3 pt-6 pb-2 text-sm font-medium">Administracija</h2>
              <NavList pages={ADMIN_PAGES} />
            </>
          )}
        </nav>
        <div className="border-border flex flex-col gap-3 border-t p-4">
          {logout.isError && <Notice kind="error">{errorText(logout.error)}</Notice>}
          <div className="flex items-center justify-between gap-2">
            <NavLink
              to="/nalog"
              className="hover:bg-background aria-[current=page]:bg-background flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg px-3"
            >
              <span className="truncate font-medium">
                {user.first_name} {user.last_name}
              </span>
              <span className="text-text-muted text-sm">Moj nalog</span>
            </NavLink>
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              aria-label="Odjavi se"
              title="Odjavi se"
              className="hover:bg-background grid size-11 shrink-0 place-items-center rounded-lg"
            >
              <LogOut aria-hidden className="size-5" />
            </button>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <AlarmBar />
        <main ref={main} id="sadrzaj" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NavList({ pages }: { pages: Page[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {pages.map(({ path, label, icon: Icon }) => (
        <li key={path}>
          <NavLink
            to={path}
            end={path === '/'}
            className="hover:bg-background aria-[current=page]:bg-primary aria-[current=page]:text-on-primary flex min-h-11 items-center gap-3 rounded-lg px-3 font-medium"
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}
