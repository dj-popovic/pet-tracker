import { PawPrint } from 'lucide-react';
import type { ReactNode } from 'react';
import { FullPage } from './ui';

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <FullPage>
      <main className="bg-surface border-border flex w-full max-w-sm flex-col gap-6 rounded-2xl border p-8 shadow-sm">
        <div className="flex flex-col items-center gap-3 text-center">
          <PawPrint aria-hidden className="text-primary size-10" />
          <h1 className="text-2xl font-semibold">{title}</h1>
        </div>
        {children}
      </main>
    </FullPage>
  );
}
