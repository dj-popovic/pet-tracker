import { listAuditLog, unwrap, type AuditOut } from '@pet-tracker/api-client';
import {
  AUDIT_ACTION,
  AUDIT_FILTERS,
  auditDetails,
  dayBounds,
  formatDate,
  formatDateTime,
  parseDate,
} from '@pet-tracker/domain';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { RecordList } from '../components/List';
import { Page } from '../components/Page';
import { Button, ButtonLink, Field, Select } from '../components/ui';

const LINK = {
  pet: '/ljubimci',
  owner: '/vlasnici',
  user: '/korisnici',
  device: '/oprema/uredjaji',
  collar: '/oprema/ogrlice',
  clinic: '/veterinari',
};

/** All that is chosen is in the address: `?vrsta=kretanje&od=2026-05-30&ljubimac=…`. */
export function AuditLogPage() {
  const [params] = useSearchParams();
  const kind = AUDIT_FILTERS.find(({ value }) => value === params.get('vrsta'));
  const from = params.get('od');
  const to = params.get('do');
  const petId = params.get('ljubimac') ?? undefined;
  return (
    <Page title="Audit log">
      <Filters />
      <RecordList
        queryKey="audit-log"
        filters={{
          group: kind?.groups,
          pet_id: petId,
          since: from ? dayBounds(from).from : undefined,
          until: to ? dayBounds(to).to : undefined,
        }}
        load={(query) => unwrap(listAuditLog({ query }))}
        searchLabel="Ko je uradio: ime ili email"
        icon={ScrollText}
        empty="Nema zapisa za izabrane uslove."
        columns={[
          {
            title: 'Vreme',
            cell: ({ at }) => <span className="whitespace-nowrap">{formatDateTime(at)}</span>,
          },
          { title: 'Ko', cell: (entry) => <Actor entry={entry} /> },
          { title: 'Šta', cell: (entry) => <What entry={entry} /> },
          { title: 'IP adresa', cell: ({ ip }) => ip },
        ]}
      />
    </Page>
  );
}

function Actor({ entry: { actor } }: { entry: AuditOut }) {
  if (!actor) return <span className="text-text-muted">Nije poznato</span>;
  return (
    <Link to={`/korisnici/${actor.id}`} className="text-primary underline">
      {actor.first_name} {actor.last_name}
    </Link>
  );
}

function What({ entry }: { entry: AuditOut }) {
  const details = auditDetails(entry);
  return (
    <>
      <p className="font-medium">
        {AUDIT_ACTION[entry.action]}
        {entry.subjects.map(({ kind, id, name }) => (
          <span key={id}>
            {': '}
            <Link to={`${LINK[kind]}/${id}`} className="text-primary underline">
              {name}
            </Link>
          </span>
        ))}
      </p>
      {details && <p className="text-text-muted text-sm">{details}</p>}
    </>
  );
}

function Filters() {
  const [params, setParams] = useSearchParams();
  const change = (name: string, value: string | null) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (value) next.set(name, value);
        else next.delete(name);
        next.delete('strana');
        return next;
      },
      { replace: true },
    );
  const petId = params.get('ljubimac');
  return (
    <div className="flex flex-col items-start gap-4">
      <div className="flex w-full flex-wrap gap-4">
        <div className="w-72">
          <Select
            label="Vrsta"
            value={params.get('vrsta') ?? ''}
            onChange={(event) => change('vrsta', event.target.value)}
          >
            <option value="">Sve</option>
            {AUDIT_FILTERS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <Day label="Od datuma" value={params.get('od')} onChange={(day) => change('od', day)} />
        <Day label="Do datuma" value={params.get('do')} onChange={(day) => change('do', day)} />
      </div>
      {petId && (
        <div className="flex flex-wrap items-center gap-3">
          <p>Prikazani su samo zapisi o jednom ljubimcu.</p>
          <ButtonLink kind="secondary" to={`/ljubimci/${petId}`}>
            Otvori ljubimca
          </ButtonLink>
          <Button type="button" kind="secondary" onClick={() => change('ljubimac', null)}>
            Prikaži sve
          </Button>
        </div>
      )}
    </div>
  );
}

function Day({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
}) {
  const [text, setText] = useState(value ? formatDate(value) : '');
  const isWrong = text.trim() !== '' && !parseDate(text);
  return (
    <div className="w-44">
      <Field
        label={label}
        placeholder="DD.MM.GGGG."
        autoComplete="off"
        error={isWrong && text.length >= 8 ? 'Unesite ispravan datum.' : undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const day = parseDate(event.target.value);
          if (day || !event.target.value.trim()) onChange(day);
        }}
      />
    </div>
  );
}
