// A4 apaisado con margen de 8 mm. El ancho y el alto dejan margen también para Carta.
const PRINT_WIDTH = "260mm";
const PRINT_HEIGHT = "184mm";

const arrivals = '.orden-ventas-manuales[data-direccion="ARRIVAL"]';
export type RowCapacity = { key: string; sheet: number; automatic: number; max: number };

function distributeRows(groups: HTMLTableSectionElement[], count: number) {
  return groups.map((group, index) => {
    const rows = Array.from(group.rows);
    const amount = Math.floor(count / groups.length) + Number(index < count % groups.length);
    const added: Node[] = [];
    for (let i = rows.length; i < amount; i++) {
      const row = rows[0].cloneNode(true);
      group.append(row);
      added.push(row);
    }
    for (const row of rows.slice(amount)) row.style.display = "none";
    return () => {
      for (const row of added) row.parentNode?.removeChild(row);
      for (const row of rows.slice(amount)) row.style.removeProperty("display");
    };
  });
}

export function prepareServicePrint(root: HTMLElement, report?: (sizes: RowCapacity[]) => void) {
  const sizes: RowCapacity[] = [];
  const restoreRows: Array<() => void> = [];
  const prepared: Array<{ page: HTMLElement; content: HTMLElement; hadPaperStyles: boolean }> = [];

  for (const page of root.querySelectorAll<HTMLElement>("[data-fit-page]")) {
    const content = page.querySelector<HTMLElement>(".service-print-content");
    if (!content) continue;
    const fit = page.dataset.fitPage === "true";
    const groups = Array.from(content.querySelectorAll<HTMLTableSectionElement>(arrivals));
    if (!fit && !groups.length) continue;
    const measuring = content.cloneNode(true) as HTMLElement;
    measuring.classList.add("service-print-paper", "service-print-measure");
    measuring.style.width = PRINT_WIDTH;
    measuring.setAttribute("aria-hidden", "true");
    const limit = document.createElement("div");
    limit.style.height = PRINT_HEIGHT;
    measuring.append(limit);
    document.body.append(measuring);
    const maxHeight = limit.getBoundingClientRect().height;
    limit.remove();
    if (groups.length && maxHeight) {
      // Medir en papel, sin el zoom de la vista previa. El resto de la hoja
      // incluye también las otras órdenes, los encabezados y los totales.
      const copies = Array.from(measuring.querySelectorAll<HTMLTableSectionElement>(arrivals));
      const height = copies[0].rows[0].getBoundingClientRect().height;
      const restore = distributeRows(copies, 0);
      const free = maxHeight - measuring.getBoundingClientRect().height;
      restore.forEach(reset => reset());
      if (height > 0) {
        const automatic = Math.max(0, Math.floor(free / height));
        const max = fit ? Math.floor(maxHeight / height) : automatic;
        const key = page.dataset.rowKey!;
        sizes.push({ key, sheet: Number(page.dataset.sheet), automatic, max });
        const count = Math.min(Number(page.dataset.rows ?? automatic), max);
        distributeRows(copies, count);
        restoreRows.push(...distributeRows(groups, count));
      }
    }
    const naturalHeight = Math.ceil(measuring.getBoundingClientRect().height);
    measuring.remove();
    if (!fit || !naturalHeight || !maxHeight) continue;

    const scale = Math.min(1, maxHeight / naturalHeight);
    page.style.setProperty("--service-paper-width", PRINT_WIDTH);
    page.style.setProperty("--service-page-scale", String(scale));
    page.dataset.fitted = "true";
    const hadPaperStyles = content.classList.contains("service-print-paper");
    content.classList.add("service-print-paper");
    prepared.push({ page, content, hadPaperStyles });
  }

  report?.(sizes);
  return () => {
    restoreRows.forEach(reset => reset());
    for (const { page, content, hadPaperStyles } of prepared) {
      delete page.dataset.fitted;
      page.style.removeProperty("--service-paper-width");
      page.style.removeProperty("--service-page-scale");
      if (!hadPaperStyles) content.classList.remove("service-print-paper");
    }
  };
}
