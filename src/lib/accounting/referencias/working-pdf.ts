import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { ars, summary, type Working } from "./working";
export async function payrollPdf(month: string, w: Working) {
  const { rows, pending, totals } = summary(w);
  if (!rows.length) throw Error("Nómina incompleta.");
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Nómina BPN · ${month}`);
  pdf.setAuthor("La Araucana");
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = () => {
    const p = pdf.addPage([595, 842]);
    p.drawText("LA ARAUCANA   /   CONTABILIDAD", {
      x: 44,
      y: 790,
      size: 10,
      font: bold,
      color: rgb(0.1, 0.32, 0.24),
    });
    p.drawText(`Nómina BPN / ${month}`, {
      x: 44,
      y: 753,
      size: 23,
      font: bold,
    });
    p.drawText(
      `Preparación interna · Revisión ${w.revision} · ${rows.length} filas con importe`,
      { x: 44, y: 727, size: 11, font: regular },
    );
    p.drawText("No acredita pagos ni sustituye el archivo .xls del banco.", {
      x: 44,
      y: 704,
      size: 10,
      font: regular,
    });
    if (pending)
      p.drawText(
        `INCOMPLETA: ${pending} destinos sin importe. Total parcial, no presentar al banco.`,
        { x: 44, y: 684, size: 10, font: bold },
      );
    p.drawText("Persona", { x: 44, y: 668, size: 10, font: bold });
    p.drawText("Importe (ARS)", { x: 470, y: 668, size: 10, font: bold });
    p.drawLine({
      start: { x: 44, y: 660 },
      end: { x: 551, y: 660 },
      thickness: 1,
    });
    p.drawText(`Página ${pdf.getPageCount()}`, {
      x: 44,
      y: 28,
      size: 9,
      font: regular,
    });
    return p;
  };
  let p = page(),
    y = 638;
  const right = (t: string) =>
    p.drawText(t, {
      x: 551 - regular.widthOfTextAtSize(t, 11),
      y,
      size: 11,
      font: regular,
    });
  for (const row of rows) {
    const parts: string[] = [];
    let line = "";
    for (const ch of row.name.normalize("NFC")) {
      if (regular.widthOfTextAtSize(line + ch, 11) > 383) {
        parts.push(line);
        line = "";
      }
      line += ch;
    }
    parts.push(line);
    if (y < 72 + parts.length * 15) {
      p = page();
      y = 638;
    }
    for (const [i, part] of parts.entries()) {
      p.drawText(part, { x: 44, y, size: 11, font: regular });
      if (i === 0) right(ars(row.values.bpn!).replaceAll("\u00a0", " "));
      y -= 15;
    }
    y -= 7;
  }
  if (y < 75) {
    p = page();
    y = 638;
  }
  p.drawText(pending ? "Total BPN parcial (informado)" : "Total BPN", {
    x: 44,
    y,
    size: 12,
    font: bold,
  });
  right(ars(totals.bpn).replaceAll("\u00a0", " "));
  if (pending) {
    for (const row of w.people.filter((x) => x.bank && x.values.bpn === null)) {
      y -= 24;
      if (y < 65) {
        p = page();
        y = 638;
      }
      p.drawText(row.name, {
        x: 44,
        y,
        size: Math.min(
          11,
          380 / Math.max(1, regular.widthOfTextAtSize(row.name, 1)),
        ),
        font: regular,
      });
      right("Sin importe");
    }
  }
  return pdf.save();
}
