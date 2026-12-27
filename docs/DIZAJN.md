# Dizajn

Osnova je profil „Emergency SOS & Safety“ iz skilla `ui-ux-pro-max`: ravan, pristupačan, visok
kontrast. Predlog skilla za pet aplikacije (3D stil, narandžasta boja) nije uzet, jer se
narandžasta meša sa bojama stanja.

- **Boje** su u `packages/design-tokens/src/index.ts`, za svetlu i tamnu temu. U ekranima nema
  ručno upisanih boja. Test proverava kontrast od najmanje 4.5:1 za tekst.
- **Plava** je glavna boja. **Crvena** je samo za alarm i grešku.
- **Status** uvek ima ikonu i tekst, nikada samo boju. Plava označava i šetnju.
- **Font** je Inter. Tekst na telefonu je 17 pt, a napomene najmanje 15 pt.
- **Ikone** su Lucide, na telefonu i na panelu. Bez emodžija.
- **Dodir**: najmanje 48 dp na telefonu i 44 px na panelu.
- **Razmaci** su umnošci od 4 i 8.
- Dugme ne prikazuje uspeh pre odgovora servera.
