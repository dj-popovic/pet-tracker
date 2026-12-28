import type { ReactNode } from 'react';

/**
 * A draft. The parts in square brackets are not known yet, and a lawyer must read it before the
 * service opens (docs/OTVORENA-PITANJA.md).
 */
export function PrivacyPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6 leading-relaxed sm:p-10">
      <h1 className="text-3xl font-semibold">Politika privatnosti</h1>
      <p className="border-status-checking text-status-checking rounded-lg border p-3">
        Nacrt. Delovi u uglastim zagradama se popunjavaju pre puštanja u rad, posle pregleda
        pravnika.
      </p>
      <p>
        Ova politika opisuje koje podatke usluga praćenja kućnih ljubimaca čuva, zašto i koliko
        dugo. Rukovalac podacima je [naziv firme], [adresa], [matični broj]. Za sva pitanja o
        podacima pišite na [email adresa].
      </p>

      <Part title="Koje podatke čuvamo">
        <List
          items={[
            'Vaše ime, email, telefon, adresu i rezervni kontakt.',
            'Podatke o ljubimcu: opis, zdravstvene napomene, broj mikročipa, slike, veterinarsku stanicu i usluge.',
            'Lokaciju ogrlice i njeno kretanje, granice perimetra, šetnje i pauze.',
            'Alarme, prijave nestanka i poruke koje smo vam zbog njih poslali.',
            'Podatke o prijavama na nalog, sa IP adresom, radi bezbednosti.',
          ]}
        />
        <p>
          Kretanje ljubimca govori i o vašim navikama, pa ga čuvamo kao vaš lični podatak. Ne
          tražimo JMBG ni broj lične karte. Lokaciju vašeg telefona ne šaljemo na naš server, a zvuk
          ne snimamo ni ako ogrlica ima mikrofon.
        </p>
      </Part>

      <Part title="Zašto ih koristimo">
        <p>
          Da bismo pratili da li je ljubimac u perimetru, obavestili vas i našeg dežurnog operatera
          kada izađe i pomogli u potrazi. Osnov je ugovor o usluzi. Podatke ne prodajemo i ne
          koristimo za reklame.
        </p>
      </Part>

      <Part title="Ko ih vidi">
        <List
          items={[
            'Vi vidite samo svoje podatke i svoje ljubimce.',
            'Naši operateri i administratori vide ih samo radi pružanja usluge. Svaki pregled kretanja se beleži.',
            'Izveštaj o nestanku dajemo policiji ili drugima samo ako ga vi zatražite ili ako nas na to obavezuje zakon.',
            'Pružaoci tehničkih usluga: [server], [SMS i pozivi], [email], Google mape, obaveštenja preko kompanija Apple, Google i Expo.',
          ]}
        />
      </Part>

      <Part title="Koliko dugo ih čuvamo">
        <List
          items={[
            'Kretanje ljubimca 90 dana. Kretanje oko alarma i tokom potrage 2 godine.',
            'Ostale podatke dok traje usluga, a posle toga [rok].',
            'Rezervne kopije 14 dana.',
            'Ugovore i račune onoliko koliko zakon propisuje: [rok].',
          ]}
        />
      </Part>

      <Part title="Vaša prava">
        <p>
          U aplikaciji, na strani Profil, možete da zatražite kopiju svojih podataka ili njihovo
          brisanje. Možete da tražite i ispravku ili ograničenje obrade. Odgovaramo u roku od 30
          dana. Ako niste zadovoljni odgovorom, možete da se obratite Povereniku za informacije od
          javnog značaja i zaštitu podataka o ličnosti.
        </p>
      </Part>

      {/* Google Play asks for a public address with these steps: /privatnost#brisanje */}
      <Part title="Brisanje naloga u aplikaciji Pet Tracker" id="brisanje">
        <p>
          U aplikaciji otvorite Profil, pa „Obriši nalog“ i unesite lozinku. Ako više nemate
          aplikaciju, pišite na [email adresa] sa adrese sa kojom ste se prijavljivali. Brišu se
          nalog, ljubimci, slike i kretanje, osim podataka koje moramo da čuvamo po zakonu. Pre
          brisanja vraćate ogrlicu, jer je naša.
        </p>
      </Part>

      <Part title="Kako ih štitimo">
        <p>
          Veza sa serverom je šifrovana, lozinke se čuvaju tako da ih niko ne može pročitati, a
          zaposleni se prijavljuju u dva koraka.
        </p>
      </Part>

      <p className="text-text-muted">Važi od [datum].</p>
    </main>
  );
}

function Part({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-6">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
