"""Extract the original columns and reconcile the historical agency workbook. Requires openpyxl."""
import datetime as dt
import hashlib
import json
import re
import sys
import zipfile
from xml.etree import ElementTree as ET
from decimal import Decimal
from pathlib import Path

import openpyxl

# The two taxi layouts, annual schedules and dual-currency sheets have different
# semantics. Retain their source cells for review instead of treating them as ARS.
SPECIAL = {
    "rodado 26": "Bloques por año y pagos en U$S.",
    "sorensen": "Dos series de cobros y tarifas junto a los movimientos.",
    "hualas": "Liquidaciones anuales con subtotales y reinicios.",
    "eco taxi": "Vales y pagos al transportista.",
    "taxistas no ecotaxi": "Vales de varios transportistas.",
    "ha": "Intercambio de asientos.",
    "relajate viajes": "Encabezados y fórmulas con sentidos de pago distintos.",
    "surprise": "Sentido de los pagos ambiguo en el encabezado.",
}
ALIASES_REVIEW = {"sorensen", "don otto-chapelco", "traful extremo"}


def text(value):
    return "" if value is None else str(value).strip()


def money(value):
    if type(value) not in (int, float):
        return None
    cents = Decimal(str(value)) * 100
    rounded = round(cents)
    return int(rounded) if abs(rounded - cents) < Decimal("0.0001") else None


def encoded(value):
    return value.isoformat() if isinstance(value, (dt.date, dt.time)) else value


def follows_balance_chain(rows, columns, saldo):
    """Older rows were sorted after entry. Verify the actual chain rather than Excel row order."""
    by_row = {r["sourceRow"]: r for r in rows}
    index = max((r["sourceRow"] for r in rows if r["savedCents"] is not None), default=0)
    visited = set()
    amount_cols = [openpyxl.utils.get_column_letter(i + 1) for i in columns]
    saldo_col = openpyxl.utils.get_column_letter(saldo + 1)
    while index:
        if index in visited or index not in by_row:
            return False
        visited.add(index)
        row = by_row[index]
        formula = row["cells"].get(saldo_col, {}).get("f", "")
        delta = sum((v or 0) * sign for v, sign in zip(row["amounts"], (1,-1,-1,1)))
        tail = "".join(f"{sign}{col}{index}" for sign, col in zip("+--+", amount_cols))
        match = re.fullmatch(r"=" + saldo_col + r"(\d+)" + re.escape(tail), formula)
        if not match:
            if formula != f"={amount_cols[0]}{index}" or row["savedCents"] != delta:
                return False
            break
        previous = int(match[1])
        before = by_row.get(previous, {}).get("savedCents")
        if before is None or before + delta != row["savedCents"]:
            return False
        index = previous
    return all(r["sourceRow"] in visited for r in rows if r["kind"] == "ENTRY")


def parse_sheet(sheet, cached, cutoff, aliases, xml_values):
    key = sheet.title.strip().lower()
    header = next((r[0].row for r in sheet.iter_rows(max_row=10)
                   if text(r[1].value).upper() in ("CONCEPTO", "ORIGEN")), None)
    if not header:
        raise ValueError(f"Falta encabezado en {sheet.title}")
    heading = text(sheet["A2"].value)
    agency = aliases.get(key) or (None if key in ALIASES_REVIEW else heading or sheet.title.strip())
    if key in ("eco taxi", "taxistas no ecotaxi"):
        agency = sheet.title.strip()
    names = [text(c.value).lower() for c in sheet[header]]
    def col(label):
        return next((i for i, name in enumerate(names) if name.startswith(label)), None)
    charge, received, owed, paid, balance = col("a cobrar"), col("pagos rec"), col("a pagar"), col("pagos ent"), col("saldo")
    if key in ("rukalhue", "traful extremo", "pomelotour"):
        paid = 6
    if key == "el claro":
        balance = 6
    if key == "andes":
        received, owed, paid, balance = 3, 4, 5, 6
    cols = [charge, received, owed, paid]
    layout = key not in SPECIAL and all(c is not None for c in [*cols, balance])
    issues = {}
    def issue(reason, row):
        issues.setdefault(reason, []).append(row)
    if not layout:
        issue(SPECIAL.get(key, "Columnas contables sin identificar."), header)
    if not agency:
        issue("Confirmar el nombre de la agencia.", 2)
    rows, running, previous_saved, last_saved, documented = [], 0, 0, None, 0
    for cells in sheet.rows:
        n = cells[0].row
        raw = {c.column_letter: {"v": encoded(cached[c.coordinate].value), **({"f": c.value} if c.data_type == "f" else {}),
                                 **({"format": c.number_format} if c.has_style else {}),
                                 **({"raw": xml_values[c.coordinate]} if c.data_type == "e" and c.coordinate in xml_values else {})}
               for c in cells if c.value is not None}
        if not raw:
            continue
        label = text(cells[1].value)
        day_value = cells[0].value
        date = day_value.date() if isinstance(day_value, dt.datetime) else None
        is_header = n <= header or label.upper() == "CONCEPTO"
        subtotal = text(day_value).lower() in ("subtotales", "subtotal", "saldo", "totales", "total")
        values = [None] * 4
        notes = []
        row_type = "SOURCE"
        saved = None
        if layout and not is_header:
            values = [money(cached[cells[i].coordinate].value) for i in cols]
            saved = money(cached[cells[balance].coordinate].value)
            has_total_formula = any(re.search(r'^=SUM\(\$?[A-Z]+\$?\d+:', str(cells[i].value), re.I) for i in cols)
            subtotal |= has_total_formula and not date and not label
            if subtotal:
                row_type = "CONTROL"
            else:
                change = sum((v or 0) * sign for v, sign in zip(values, (1,-1,-1,1)))
                running += change
                monetary = any(v not in (None, 0) for v in values)
                row_type = "ENTRY" if monetary else "NOTE" if label or day_value is not None else "CONTROL"
                for index, val in zip(cols, values):
                    cell = cells[index]
                    if val is None and text(cell.value):
                        notes.append(f"Revisar importe en {cell.column_letter}.")
                    if val and re.search(r'USD|U\$S|US\$', cell.number_format, re.I):
                        notes.append("Confirmar moneda.")
                if monetary and date and date > cutoff:
                    notes.append("Fecha posterior al corte.")
                if monetary and (not date or date.year < 2010):
                    notes.append("Fecha ausente o atípica.")
                if saved is None and monetary:
                    notes.append("Movimiento sin saldo numérico de control.")
                if saved is not None and saved != previous_saved + change:
                    notes.append("El cambio del saldo no coincide con las cuatro columnas.")
                if "!" in str(cells[balance].value):
                    notes.append("El saldo referencia otra hoja.")
            if saved is not None:
                last_saved, previous_saved = saved, saved
                if subtotal and saved != running:
                    notes.append("El cierre no coincide con los movimientos.")
        elif not is_header and (date or label):
            row_type = "REVIEW"
        for reason in set(notes):
            issue(reason, n)
        if row_type == "ENTRY":
            documented += 1
        rows.append(dict(sourceRow=n, kind=row_type, dateText=text(encoded(date or day_value)) or None,
                         concept=label or None, amounts=values, savedCents=saved, cells=raw, notes=notes))
    reason = "El cambio del saldo no coincide con las cuatro columnas."
    if layout and reason in issues and follows_balance_chain(rows, cols, balance):
        del issues[reason]
        for row in rows:
            row["notes"] = [note for note in row["notes"] if note != reason]
    if layout and last_saved != running:
        issue("Revisar la diferencia del saldo final.", rows[-1]["sourceRow"])
    # A date issue affects chronology, but cannot change the signed amount.
    blocking = [why for why in issues if why != "Fecha ausente o atípica."]
    status = "REVIEW" if blocking else ("RECONCILED" if documented else "EMPTY")
    return dict(sheet=sheet.title, agency=agency, header=heading, status=status, issues=issues,
                calculatedCents=running if layout else None, savedCents=last_saved,
                entries=documented, rows=rows)


def main():
    path, target = map(Path, sys.argv[1:3])
    cutoff = dt.date.fromisoformat(sys.argv[3])
    aliases = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
    formulas = openpyxl.load_workbook(path, data_only=False)
    cached = openpyxl.load_workbook(path, data_only=True)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    # Preserve the original Excel serial when the typed reader reports an invalid date.
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as archive:
        from posixpath import normpath, join
        book = ET.fromstring(archive.read("xl/workbook.xml"))
        rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))}
        sheets = []
        for tab in book.findall("s:sheets/s:sheet", ns):
            name = tab.get("name")
            rel = tab.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
            location = rels[rel]
            xml = ET.fromstring(archive.read(normpath(join("xl", location)).lstrip("/")))
            serials = {c.get("r"): c.findtext("s:v", namespaces=ns) for c in xml.findall(".//s:c", ns)}
            sheets.append(parse_sheet(formulas[name], cached[name], cutoff, aliases, serials))
    confirmations = json.loads(sys.argv[5]) if len(sys.argv) > 5 else {}
    for sheet in sheets:
        item = confirmations.get(sheet["sheet"])
        if item:
            if (item["sha256"] != digest or item["cents"] != sheet["calculatedCents"]
                    or not sheet["agency"] or not item["reason"].strip()):
                raise ValueError("La confirmación no corresponde a esta cuenta, saldo y versión.")
            sheet["status"] = "CONFIRMED"
            sheet["confirmation"] = item["reason"]
    payload = dict(source=path.name, sha256=digest, cutoff=str(cutoff), sheets=sheets)
    with target.open("x", encoding="utf8") as out:
        json.dump(payload, out, ensure_ascii=False, allow_nan=False)
    for s in sheets:
        print(s["sheet"], s["status"], s["entries"], s["calculatedCents"], s["savedCents"],
              {k: (len(v),v[:3]) for k,v in s["issues"].items()})

if __name__ == "__main__":
    main()
