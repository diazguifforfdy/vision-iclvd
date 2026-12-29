import json
import os
import re
import sys
import pypdf

SOURCE_DIR = r"C:\Users\guiff\Desktop\OSCAR GALDONA IMPRIMIR"
OUT_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "oscar_galdona.json")

MONTHS_ES = {
    "enero": "01",
    "febrero": "02",
    "marzo": "03",
    "abril": "04",
    "mayo": "05",
    "junio": "06",
    "julio": "07",
    "agosto": "08",
    "septiembre": "09",
    "setiembre": "09",
    "octubre": "10",
    "noviembre": "11",
    "diciembre": "12",
}


def clean_title_from_filename(filename: str) -> str:
    name = os.path.splitext(filename)[0]
    name = re.sub(r"\s*-\s*Booklet\s*(\(\d+\))?\s*$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\.docx\b", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\s+", " ", name).strip(" -_")
    # Title case preserving Spanish punctuation
    return name.title() if name.isupper() else name


def parse_date_es(text: str) -> str:
    m = re.search(
        r"(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:del\s+año\s+|de\s+)(\d{4})",
        text,
        flags=re.IGNORECASE,
    )
    if not m:
        return ""
    day = int(m.group(1))
    month = MONTHS_ES.get(m.group(2).lower(), "01")
    year = m.group(3)
    return f"{year}-{month}-{day:02d}"


def split_booklet_pages(full_pages_text: list[str]) -> list[tuple[int, str]]:
    """Extrae páginas lógicas numeradas (ordenando correctamente folletos de impresión 2-en-1)."""
    logical_pages: dict[int, list[str]] = {}
    fallback_pages: list[tuple[int, str]] = []
    # Detectar cuántas páginas lógicas existen aprox. (2 por hoja después de la portada)
    max_expected = max(12, len(full_pages_text) * 2 + 4)

    for sheet_idx, raw in enumerate(full_pages_text):
        text = (raw or "").replace("\r\n", "\n").replace("\r", "\n")
        if sheet_idx == 0:
            # Portada (no suele llevar número de página)
            continue

        lines = text.split("\n")
        chunks: list[tuple[int | None, list[str]]] = []
        current_num: int | None = None
        current_lines: list[str] = []

        for line in lines:
            m = re.match(r"^\s*(\d{1,3})\s*$", line)
            if m:
                n = int(m.group(1))
                if 1 <= n <= max_expected and n not in logical_pages:
                    if current_lines or current_num is not None:
                        chunks.append((current_num, current_lines))
                    current_num = n
                    current_lines = []
                    continue
            current_lines.append(line)

        if current_lines or current_num is not None:
            chunks.append((current_num, current_lines))

        has_numbers = any(num is not None for num, _ in chunks)
        if has_numbers:
            for num, clines in chunks:
                body = "\n".join(clines).strip()
                if num is not None and body:
                    logical_pages.setdefault(num, []).append(body)
        else:
            body = text.strip()
            if body:
                fallback_pages.append((sheet_idx, body))

    if logical_pages:
        ordered = [(n, "\n\n".join(parts)) for n, parts in sorted(logical_pages.items())]
        return ordered
    return fallback_pages


def merge_pages_into_paragraphs(ordered_pages: list[tuple[int, str]]) -> list[str]:
    """Une líneas envueltas en párrafos limpios y une frases partidas entre salto de página."""
    combined_blocks: list[str] = []
    for _num, page_text in ordered_pages:
        # Separar por líneas en blanco
        raw_blocks = re.split(r"\n\s*\n+", page_text.strip())
        for blk in raw_blocks:
            joined = re.sub(r"\s+", " ", blk.replace("\n", " ")).strip()
            if not joined:
                continue
            # Si el bloque anterior NO termina en puntuación final y el nuevo empieza en minúscula, unirlo
            if (
                combined_blocks
                and not re.search(r'[.!?:"»”)]$', combined_blocks[-1])
                and re.match(r"^[a-záéíóúñ¿¡,;]", joined)
            ):
                combined_blocks[-1] = f"{combined_blocks[-1]} {joined}"
            else:
                combined_blocks.append(joined)

    # Quitar pie de fecha final si se repite como último párrafo corto
    return [b for b in combined_blocks if len(b) > 1]


def extract_all():
    if not os.path.isdir(SOURCE_DIR):
        print(f"ERROR: No se encontró la carpeta: {SOURCE_DIR}", file=sys.stderr)
        sys.exit(1)

    files = sorted(f for f in os.listdir(SOURCE_DIR) if f.lower().endswith(".pdf"))
    mensajes = []
    errores = []

    for idx, fn in enumerate(files, start=1):
        full_path = os.path.join(SOURCE_DIR, fn)
        try:
            reader = pypdf.PdfReader(full_path)
            raw_pages = [p.extract_text() or "" for p in reader.pages]
            cover_text = raw_pages[0] if raw_pages else ""
            ordered_pages = split_booklet_pages(raw_pages)
            parrafos = merge_pages_into_paragraphs(ordered_pages)

            fecha = parse_date_es(cover_text)
            if not fecha and parrafos:
                fecha = parse_date_es(" ".join(parrafos[-3:]))

            titulo = clean_title_from_filename(fn)
            # Generar código corto estable tipo OG-YYYYMMDD o OG-001
            if fecha:
                codigo = f"OG-{fecha.replace('-', '')[2:]}"
            else:
                codigo = f"OG-{idx:03d}"

            mensajes.append({
                "id": f"og-{idx:03d}",
                "codigo": codigo,
                "titulo": titulo,
                "fecha": fecha,
                "lugar": "Barquisimeto, Venezuela",
                "autor": "Oscar Galdona",
                "fuente": "Oscar Galdona",
                "archivo": fn,
                "paginas_pdf": len(raw_pages),
                "paginas_logicas": len(ordered_pages),
                "parrafos": parrafos,
            })
        except Exception as e:
            errores.append((fn, str(e)))

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(mensajes, fh, ensure_ascii=False, indent=2)

    total_parrafos = sum(len(m["parrafos"]) for m in mensajes)
    con_fecha = sum(1 for m in mensajes if m["fecha"])
    sin_texto = [m["archivo"] for m in mensajes if len(m["parrafos"]) == 0]

    print(f"OK: {len(mensajes)}/{len(files)} PDFs extraídos -> {OUT_PATH}")
    print(f"Total párrafos: {total_parrafos:,}")
    print(f"Con fecha detectada: {con_fecha}/{len(mensajes)}")
    print(f"Sin texto (revisar OCR): {len(sin_texto)}")
    if sin_texto:
        for s in sin_texto[:10]:
            print("  SIN TEXTO:", s)
    if errores:
        print(f"Errores ({len(errores)}):")
        for fn, err in errores[:10]:
            print(f"  ERROR {fn}: {err}")


if __name__ == "__main__":
    extract_all()
