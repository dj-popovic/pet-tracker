"""The report about a lost pet as a PDF, for the police or a vet. Its text is in Serbian."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from fpdf import FPDF, XPos, YPos
from fpdf.fonts import FontFace

from app.clock import LOCAL_ZONE, local_today, utcnow
from app.models import LostKind, LostReport, Pet, PhotoKind, Sex, Species
from app.services import photos
from app.services.lost import Stop

MAX_ROWS = 300
MAX_PHOTOS = 4

_FONTS = Path(__file__).parents[1] / "assets" / "inter"
_TITLE = {
    LostKind.LOST: "Izveštaj o nestanku ljubimca",
    LostKind.STOLEN: "Izveštaj o krađi ljubimca",
}
_SPECIES = {Species.DOG: "Pas", Species.CAT: "Mačka", Species.OTHER: "Druga vrsta"}
_SEX = {Sex.MALE: "Mužjak", Sex.FEMALE: "Ženka"}
# What helps most in recognising the animal comes first.
_PHOTO_ORDER = [PhotoKind.FULL_BODY, PhotoKind.MARKS, PhotoKind.FACE, None]

_GRAY = (71, 85, 105)
_LINE = (213, 220, 229)
_HEAD = FontFace(emphasis="BOLD", fill_color=(245, 247, 250))

Fields = list[tuple[str, str | None]]


@dataclass(frozen=True)
class Document:
    """Plain values, so that drawing can run outside the database session."""

    title: str
    sections: list[tuple[str, Fields]]
    photos: list[Path]
    way: Sequence[Stop]
    period: str


def _time(moment: datetime | None) -> str | None:
    return moment.astimezone(LOCAL_ZONE).strftime("%d.%m.%Y. u %H:%M") if moment else None


def _yes_no(value: bool | None) -> str | None:
    return None if value is None else "Da" if value else "Ne"


def _age(pet: Pet) -> str | None:
    if pet.birth_date is None:
        return None
    today, born = local_today(), pet.birth_date
    months = (today.year - born.year) * 12 + today.month - born.month - (today.day < born.day)
    about = "oko " if pet.birth_date_is_approximate else ""
    return f"{about}{months // 12} god. {months % 12} mes."


def collect(
    pet: Pet, report: LostReport, way: Sequence[Stop], since: datetime, until: datetime
) -> Document:
    owner, user, clinic = pet.owner, pet.owner.user, pet.vet_clinic
    pictures = sorted(
        pet.photos, key=lambda photo: (_PHOTO_ORDER.index(photo.kind), not photo.is_primary)
    )
    sections: list[tuple[str, Fields]] = [
        (
            "Prijava",
            [
                ("Vrsta prijave", "Krađa" if report.kind is LostKind.STOLEN else "Nestanak"),
                ("Prijavljeno", _time(report.reported_at)),
                ("Poslednji put viđen", _time(report.last_seen_at)),
                ("Okolnosti", report.last_seen_note),
            ],
        ),
        (
            "Ljubimac",
            [
                ("Ime", pet.name),
                ("Vrsta", _SPECIES[pet.species]),
                ("Rasa", pet.breed),
                ("Pol", _SEX[pet.sex] if pet.sex else None),
                ("Starost", _age(pet)),
                ("Boja", pet.color),
                ("Težina", f"{pet.weight_kg:g} kg".replace(".", ",")),
                ("Posebna obeležja", pet.distinctive_marks),
                ("Broj mikročipa", pet.microchip_number or "Nije čipovan"),
                ("Broj pasoša", pet.passport_number),
                ("Može da ujede", _yes_no(pet.is_aggressive)),
                ("Prilazi nepoznatima", _yes_no(pet.approaches_strangers)),
                ("Ponašanje", pet.temperament),
                ("Na šta reaguje", pet.recall_notes),
            ],
        ),
        (
            "Vlasnik",
            [
                ("Ime i prezime", f"{user.first_name} {user.last_name}"),
                ("Telefon", user.phone),
                ("Adresa", f"{owner.address}, {owner.city}"),
                ("Rezervni kontakt", owner.backup_contact_name),
                ("Telefon", owner.backup_contact_phone),
            ],
        ),
    ]
    if clinic:
        sections.append(
            (
                "Veterinar",
                [
                    ("Stanica", clinic.name),
                    ("Adresa", ", ".join(filter(None, (clinic.address, clinic.city))) or None),
                    ("Telefon", clinic.phone),
                    ("Dežurni telefon", clinic.emergency_phone),
                ],
            )
        )
    return Document(
        title=f"{_TITLE[report.kind]}: {pet.name}",
        sections=sections,
        photos=[
            photos.file_path(photo.storage_key, thumb=False) for photo in pictures[:MAX_PHOTOS]
        ],
        way=way,
        period=f"Od {_time(since)} do {_time(until)}",
    )


class _Pdf(FPDF):
    def footer(self) -> None:
        self.set_y(-12)
        self.set_font("Inter", size=8)
        self.set_text_color(*_GRAY)
        self.cell(0, 5, f"Sadrži lične podatke. Strana {self.page_no()} od {{nb}}", align="C")
        self.set_text_color(0)


def _heading(pdf: FPDF, text: str) -> None:
    # Not alone at the bottom of a page.
    if pdf.will_page_break(24):
        pdf.add_page()
    pdf.ln(4)
    pdf.set_font("Inter", "B", 13)
    pdf.cell(0, 8, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_draw_color(*_LINE)
    pdf.line(pdf.l_margin, pdf.get_y(), pdf.w - pdf.r_margin, pdf.get_y())
    pdf.ln(2)


def _fields(pdf: FPDF, fields: Fields) -> None:
    for label, value in fields:
        if not value:
            continue
        if pdf.will_page_break(7):
            pdf.add_page()
        top, page = pdf.get_y(), pdf.page
        pdf.set_font("Inter", size=10)
        pdf.set_text_color(*_GRAY)
        pdf.cell(50, 6, label)
        pdf.set_text_color(0)
        pdf.set_xy(pdf.l_margin + 50, top)
        pdf.multi_cell(0, 6, value, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if pdf.page == page and pdf.get_y() < top + 6:
            pdf.set_y(top + 6)


def _photos(pdf: FPDF, paths: Sequence[Path]) -> None:
    gap, height = 4, 62
    width = (pdf.epw - gap) / 2
    for index in range(0, len(paths), 2):
        if pdf.will_page_break(height + gap):
            pdf.add_page()
        top = pdf.get_y()
        for column, path in enumerate(paths[index : index + 2]):
            left = pdf.l_margin + column * (width + gap)
            pdf.image(path, x=left, y=top, w=width, h=height, keep_aspect_ratio=True)
        pdf.set_y(top + height + gap)


def _way(pdf: FPDF, way: Sequence[Stop]) -> None:
    pdf.set_font("Inter", size=9)
    pdf.set_draw_color(*_LINE)
    with pdf.table(
        col_widths=(34, 34, 42, 24), text_align="LEFT", line_height=5.5, headings_style=_HEAD
    ) as table:
        table.row(("Od", "Do", "Mesto (otvara mapu)", "Tačnost"))
        for stop in way:
            place = f"{stop.lat:.5f}, {stop.lon:.5f}"
            row = table.row()
            row.cell(_time(stop.since) or "")
            row.cell(_time(stop.until) or "")
            link = (
                f"https://www.google.com/maps/search/?api=1&query={stop.lat:.5f}%2C{stop.lon:.5f}"
            )
            row.cell(place, link=link)
            row.cell("GPS" if stop.exact else "Približno")


def render(document: Document) -> bytes:
    pdf = _Pdf(format="A4")
    pdf.set_auto_page_break(True, margin=16)
    pdf.add_font("Inter", "", _FONTS / "Regular.ttf")
    pdf.add_font("Inter", "B", _FONTS / "SemiBold.ttf")
    pdf.set_title(document.title)
    pdf.set_lang("sr-Latn")
    pdf.add_page()
    pdf.set_font("Inter", "B", 18)
    pdf.multi_cell(0, 9, document.title, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Inter", size=10)
    pdf.set_text_color(*_GRAY)
    pdf.cell(0, 6, f"Napravljeno {_time(utcnow())}", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_text_color(0)
    for title, fields in document.sections:
        _heading(pdf, title)
        _fields(pdf, fields)
    pictures = [path for path in document.photos if path.exists()]
    if pictures:
        _heading(pdf, "Slike")
        _photos(pdf, pictures)
    _heading(pdf, "Vremena i mesta kretanja")
    pdf.set_font("Inter", size=10)
    pdf.multi_cell(0, 6, document.period, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(2)
    if document.way:
        _way(pdf, document.way)
    else:
        pdf.multi_cell(0, 6, "Za ovaj period nema lokacija.", align="L")
    return bytes(pdf.output())
