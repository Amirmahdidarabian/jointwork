"""Index the verified 1404 base-rate PDFs without modifying the source files."""

import argparse
import hashlib
import json
import re
import urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile

import pymupdf


DATA = Path(__file__).resolve().parents[1] / ".jointwork-data"
PUBLICATIONS = (
    (
        "abnieh-1404",
        "ابنیه",
        "https://nassira.ir/wp-content/uploads/2025/10/Abnieh1404.pdf",
        "c49e315548152da03d54394ca46b558592817de1ad24b29392d84311216fae0f",
        (("010715", 1_674_000, 19), ("010517", -104_500, 17), ("030905", None, 37)),
    ),
    (
        "mechanical-1404",
        "تأسیسات مکانیکی",
        "https://haftshahraria.com/wp-content/uploads/2026/02/12-Mechanic1404.pdf",
        "fba1353c19ed2f823934c107fb387a90ccff7050c1e8e8d7ac27c7f42406c855",
        (("010206", 5_320_000, 11),),
    ),
    (
        "electrical-1404",
        "تأسیسات برقی",
        "https://haftshahraria.com/wp-content/uploads/2026/02/13-barghi1404.pdf",
        "a6b2901556c5910750adc105e5a9dbc74a1e1844aa5f95c237e46984f30675ef",
        (("031406", 26_472_000, 19),),
    ),
)


def clean(text):
    text = " ".join(text.replace("\u00ad", "").split())
    return (
        text.replace("فوالد", "فولاد")
        .replace("باالسری", "بالاسری")
        .replace("ابالغ", "ابلاغ")
        .replace("اقالم", "اقلام")
        .replace("مالت", "ملات")
        .replace("الیه", "لایه")
        .replace("برچ یدن", "برچیدن")
        .replace("صل ف ", "فصل ")
    )


def repair_digit_maps(document):
    # These three PDFs use a faulty ToUnicode table: e.g. the visible zero
    # extracts as 1, and the thousands separator extracts as a digit.
    # Glyph/CID mappings apply only to the hash-verified input files above.
    maps = {
        "HM FLotoos": dict(zip([473, *range(464, 473), 476], "0123456789٬")),
        "B Lotus": dict(zip(range(14, 24), "0123456789")),
    }
    visited = set()
    for page in document:
        for font_xref, _, _, font_name, *_ in page.get_fonts():
            plain_font = font_name.split("+")[-1].split(",")[0]
            if plain_font not in maps:
                continue
            kind, reference = document.xref_get_key(font_xref, "ToUnicode")
            if kind != "xref":
                continue
            xref = int(reference.split()[0])
            if xref in visited:
                continue
            visited.add(xref)
            mapping = maps[plain_font]
            overrides = "\n".join(f"<{cid:04X}> <{ord(value):04X}>" for cid, value in mapping.items())
            addition = f"{len(mapping)} beginbfchar\n{overrides}\nendbfchar\n".encode()
            cmap = document.xref_stream(xref)
            document.update_stream(xref, cmap.replace(b"endcmap", addition + b"endcmap"))


def cell_text(page, cell):
    return clean(page.get_text(clip=cell)) if cell else ""


def rate_cells(page):
    for table in page.find_tables().tables:
        if table.col_count not in (6, 7):
            continue
        headings = [cell_text(page, cell) for cell in table.rows[0].cells]
        if all(word in headings[i] for i, word in ((2, "بهای"), (3, "واحد"), (-1, "شماره"))):
            for row in table.rows[1:]:
                yield row.cells[2], row.cells[3], row.cells[4], row.cells[-1]
            return

    # The last mobilization table has a merged footer. Its four data rows
    # have identical coordinates in the verified PDFs.
    code = cell_text(page, (489.5, 139.5, 536.5, 216))
    if code.startswith("991401"):
        for top, bottom in zip((139.5, 216, 255, 293.5), (216, 255, 293.5, 351)):
            yield tuple(
                (left, top, right, bottom)
                for left, right in ((148.6, 193.7), (194.4, 262.2), (262.7, 440.5), (489.6, 536.5))
            )


def extract_rate_rows(page, header):
    for cells in rate_cells(page):
        price, unit, description, code = (cell_text(page, cell) for cell in cells)
        code = code.strip(" ا")
        if not code and not price:
            continue  # blank row or a merged total
        if not re.fullmatch(r"[0-9]{6}", code) or not description:
            raise ValueError(f"PDF page {page.number + 1}: invalid row {code!r} ({price!r})")
        price = price.replace(" ", "").replace("−", "-")
        if price.endswith("-"):
            price = f"-{price[:-1]}"
        if price and not re.fullmatch(r"-?(?:[0-9]+|[0-9]{1,3}(?:٬[0-9]{3})+)", price):
            raise ValueError(f"PDF page {page.number + 1}: invalid rate {price!r} for {code}")
        yield {
            "kind": "rate",
            "page": page.number + 1,
            "section": header,
            "code": code,
            "text": description,
            "unit": unit,
            "rateRial": int(price.replace("٬", "")) if price else None,
        }


def extract_guidance(page, header):
    body = pymupdf.Rect(38, 72, page.rect.width - 35, 782)
    lines = (clean(block[4]) for block in page.get_text("blocks", clip=body) if block[6] == 0)
    text = ""
    for line in (line for line in lines if line and line != header):
        if text and (len(text) + len(line) > 720 or re.match(r"^\d+(?:\s*-\s*\d+)*\s*\.", line)):
            yield {"kind": "guidance", "page": page.number + 1, "section": header, "text": text}
            text = ""
        text = f"{text} {line}".strip()
    if text:
        yield {"kind": "guidance", "page": page.number + 1, "section": header, "text": text}


def extract_publication(path, samples):
    with pymupdf.open(path) as original:
        repair_digit_maps(original)
        document_bytes = original.tobytes()
    entries = []
    with pymupdf.open(stream=document_bytes, filetype="pdf") as document:
        for page in document:
            if page.number < 3:  # Circular cover and contents
                continue
            header = clean(page.get_text(clip=pymupdf.Rect(35, 20, page.rect.width - 34, 45)))
            table_heading = page.get_text(clip=pymupdf.Rect(35, 80, page.rect.width - 34, 137))
            rows = (
                list(extract_rate_rows(page, header))
                if all(word in table_heading for word in ("شماره", "واحد", "مقدار"))
                else []
            )
            entries.extend(rows or extract_guidance(page, header))

    rates = [(r["code"], r["rateRial"], r["page"]) for r in entries if r["kind"] == "rate"]
    if not set(samples).issubset(rates):
        raise ValueError("The reference rates and pages did not match the rendered PDF")
    return entries, len(rates)


def get_pdf(source_id, url, expected_hash, allow_download):
    path = DATA / "rate-sources" / f"{source_id}.pdf"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        if not allow_download:
            raise FileNotFoundError(f"{path} is missing. Run with --download or place the PDF there.")
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != expected_hash:
            raise ValueError(f"{source_id}: downloaded PDF does not match the verified version")
        path.write_bytes(data)
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected_hash:
            raise ValueError(f"{source_id}: local PDF does not match the verified version")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Download missing public PDFs")
    args = parser.parse_args()
    publications = []
    for source_id, discipline, url, expected_hash, samples in PUBLICATIONS:
        path = get_pdf(source_id, url, expected_hash, args.download)
        entries, rate_count = extract_publication(path, samples)
        publications.append({
            "id": source_id,
            "discipline": discipline,
            "year": 1404,
            "url": url,
            "entries": entries,
        })
        print(f"{source_id}: {rate_count} rate rows, {len(entries) - rate_count} guidance excerpts")

    target = DATA / "rate-library.json"
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=DATA, delete=False) as output:
        json.dump({"publications": publications}, output, ensure_ascii=False, separators=(",", ":"))
    Path(output.name).replace(target)
    print(target)


if __name__ == "__main__":
    main()
