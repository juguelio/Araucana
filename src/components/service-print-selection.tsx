"use client";

import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ImprimirTodas } from "@/components/imprimir-todas";
import { PrintSizeControl } from "./print-size-control";
import { prepareServicePrint, type RowCapacity } from "./service-print-fit";
import { PrintTypography, printFontStyle, type PrintFontSizes } from "./service-print-typography";
import "./service-print-selection.css";

export type ServicePrintDocument = {
  id: string;
  title: string;
  detail: string;
  content: ReactNode;
  table?: "airport" | "route";
};

type Choice = { included: boolean; sheet: number };
type Scope = { documentId?: string };
type PrintSheet = [number, ServicePrintDocument[]];
const OpenOrderPreview = createContext<(id: string) => void>(() => {});

export function ServiceOrderPrintButton({ documentId }: { documentId: string }) {
  const open = useContext(OpenOrderPreview);
  return <button className="ghost-button" type="button" aria-haspopup="dialog" onClick={() => open(documentId)}>Imprimir</button>;
}

function printSheets(documents: ServicePrintDocument[], choices: Record<string, Choice>): PrintSheet[] {
  const groups = new Map<number, ServicePrintDocument[]>();
  for (const document of documents) {
    const { included, sheet } = choices[document.id];
    if (!included) continue;
    const group = groups.get(sheet) ?? [];
    group.push(document);
    groups.set(sheet, group);
  }
  return [...groups.entries()].sort(([left], [right]) => left - right);
}

export function ServicePrintSelection({ documents, children, defaultGrouped = false, preview = false, openPreview = false }: {
  documents: ServicePrintDocument[];
  children?: ReactNode;
  defaultGrouped?: boolean;
  preview?: boolean;
  openPreview?: boolean;
}) {
  const hasOriginal = children != null;
  const [scope, setScope] = useState<Scope | null>(preview && openPreview ? {} : null);
  const [printConfigured, setPrintConfigured] = useState(false);
  const printRoot = useRef<HTMLDivElement>(null);
  const [fitSingles, setFitSingles] = useState(preview);
  const [rows, setRows] = useState<Record<string, number>>({});
  const [fontSizes, setFontSizes] = useState<PrintFontSizes>({});
  const configureOnPrint = hasOriginal || preview;
  useEffect(() => {
    let reset: (() => void) | undefined;
    const beforePrint = () => {
      reset?.();
      if (document.documentElement.hasAttribute("data-imprimir-una")) return;
      if (configureOnPrint) flushSync(() => setPrintConfigured(true));
      if (printRoot.current) reset = prepareServicePrint(printRoot.current);
    };
    const afterPrint = () => {
      reset?.();
      reset = undefined;
      if (configureOnPrint) setPrintConfigured(false);
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      reset?.();
    };
  }, [configureOnPrint]);
  const [initialChoices] = useState<Record<string, Choice>>(() =>
    Object.fromEntries(documents.map(({ id }, index) => [id, { included: true, sheet: defaultGrouped ? 1 : index + 1 }]))
  );
  const [choices, setChoices] = useState(initialChoices);
  const selected = documents.filter(({ id }) => choices[id].included);
  const sheets = printSheets(documents, choices);
  const individual = scope?.documentId ? documents.find(({ id }) => id === scope.documentId) : undefined;
  const previewSheets: PrintSheet[] = individual ? [[1, [individual]]] : sheets;
  const availableDocuments = individual ? [individual] : documents;

  function change(id: string, update: Partial<Choice>) {
    setChoices((previous) => ({ ...previous, [id]: { ...previous[id], ...update } }));
  }

  function markAll(included: boolean) {
    setChoices((previous) => Object.fromEntries(
      Object.entries(previous).map(([id, choice]) => [id, { ...choice, included }])
    ));
  }

  function groupSelected() {
    setChoices((previous) => {
      const sheets = Object.values(previous).filter((choice) => choice.included).map((choice) => choice.sheet);
      if (sheets.length < 2) return previous;
      const sheet = Math.min(...sheets);
      return Object.fromEntries(
        Object.entries(previous).map(([id, choice]) => [id, choice.included ? { ...choice, sheet } : choice])
      );
    });
  }

  if (!documents.length) return children ?? null;

  const fitOption = (
    <label className="driver-print-choice">
      <input type="checkbox" checked={fitSingles} onChange={(event) => setFitSingles(event.target.checked)} />
      {individual || documents.length === 1 ? "Ajustar a una hoja" : "Ajustar también las órdenes individuales a una hoja"}
    </label>
  );
  const options = (!preview || (scope && !individual)) && (
    <fieldset className={preview ? "driver-print-options" : "driver-print-options plain-card no-print"}>
        <legend>Qué órdenes imprimir</legend>
        {documents.length > 1 && (
          <p className="muted">Elegí el mismo número de hoja para las órdenes que querés imprimir juntas.</p>
        )}
        <ul className="driver-print-choices">
          {documents.map(({ id, title, detail }) => (
            <li key={id}>
              <label className="driver-print-choice">
                <input type="checkbox" checked={choices[id].included}
                  onChange={(event) => change(id, { included: event.target.checked })} />
                <span><strong>{title}</strong><small>{detail}</small></span>
              </label>
              {documents.length > 1 && (
                <label className="driver-print-sheet-choice">
                  <span>Hoja</span>
                  <select aria-label={`Hoja de ${title} · ${detail}`} value={choices[id].sheet} disabled={!choices[id].included}
                    onChange={(event) => change(id, { sheet: Number(event.target.value) })}>
                    {documents.map(({ id: optionId }, index) => <option key={optionId} value={index + 1}>{index + 1}</option>)}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
        <div className="inline-actions driver-print-actions">
          {!preview && fitOption}
          {documents.length > 1 && (
            <>
              <button className="ghost-button" type="button" disabled={selected.length === documents.length} onClick={() => markAll(true)}>Marcar todas</button>
              <button className="ghost-button" type="button" disabled={!selected.length} onClick={() => markAll(false)}>Desmarcar todas</button>
              <button className="ghost-button" type="button" disabled={sheets.length < 2} onClick={groupSelected}>Juntar seleccionadas</button>
            </>
          )}
          {!preview && (selected.length
            ? <ImprimirTodas cantidad={selected.length} />
            : <button className="button" type="button" disabled>Imprimir</button>)}
        </div>
    </fieldset>
  );

  return (
    <>
      {preview ? (
        <div className="service-print-launch no-print">
          <button className="button" type="button" aria-haspopup="dialog" onClick={() => setScope({})}>
            {documents.length === 1 ? "Imprimir" : `Imprimir las ${documents.length} órdenes`}
          </button>
        </div>
      ) : options}
      {hasOriginal && (
        <div className={printConfigured ? "service-print-original no-print" : "service-print-original"}>
          <OpenOrderPreview.Provider value={(documentId) => setScope({ documentId })}>{children}</OpenOrderPreview.Provider>
        </div>
      )}
      {preview && !hasOriginal && (
        <div className={printConfigured ? "service-print-original no-print" : "service-print-original"}>
          <PrintPages sheets={printSheets(documents, initialChoices)} fitSingles={false} showLabels={documents.length > 1} />
        </div>
      )}
      {(printConfigured || (!preview && !hasOriginal)) && (
        <div ref={printRoot} className={configureOnPrint ? "service-print-output service-print-only" : "service-print-output"}>
          <PrintPages sheets={previewSheets} fitSingles={fitSingles} showLabels={!preview && documents.length > 1}
            rows={rows} fontSizes={preview ? fontSizes : undefined} />
        </div>
      )}
      {!preview && sheets.length === 0 && <p className="plain-card admin-section no-print">Marcá al menos una orden para imprimir.</p>}
      {preview && scope && (
        <PrintPreview rows={rows} onRowsChange={setRows} sheets={previewSheets} fitSingles={fitSingles} fontSizes={fontSizes} onClose={() => setScope(null)}>
          {fitOption}
          {individual ? <p className="service-print-individual"><strong>{individual.title}</strong><br />{individual.detail}</p> : options}
          <PrintTypography sizes={fontSizes} onChange={setFontSizes} hasColumns={availableDocuments.some(({ table }) => table != null)}
            hasPaymentMethod={availableDocuments.some(({ table }) => table === "airport")} />
        </PrintPreview>
      )}
    </>
  );
}

function PrintPages({ sheets, fitSingles, showLabels, fontSizes, rows }: {
  rows?: Record<string, number>;
  sheets: PrintSheet[];
  fitSingles: boolean;
  showLabels?: boolean;
  fontSizes?: PrintFontSizes;
}) {
  const style = fontSizes && printFontStyle(fontSizes);
  return sheets.map(([sheet, group]) => {
    const rowKey = JSON.stringify(group.map(doc => doc.id));
    return (
      <section data-sheet={sheet} data-row-key={rowKey} data-rows={rows?.[rowKey]} className="driver-print-sheet" data-fit-page={group.length > 1 || fitSingles} key={sheet}>
        {showLabels && <h3 className="driver-print-sheet-title no-print">Hoja {sheet}</h3>}
        <div className={fontSizes ? "service-print-content service-print-paper" : "service-print-content"} style={style}>
          {group.map(({ id, content }) => <div className="driver-orders-document" key={id}>{content}</div>)}
        </div>
      </section>
    );
  });
}

function PrintPreview({ sheets, fitSingles, fontSizes, rows, onRowsChange, onClose, children }: {
  rows: Record<string, number>;
  onRowsChange: (rows: Record<string, number>) => void;
  sheets: PrintSheet[];
  fitSingles: boolean;
  fontSizes: PrintFontSizes;
  onClose: () => void;
  children: ReactNode;
}) {
  const [capacities, setCapacities] = useState<RowCapacity[]>([]);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pages = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    const container = pages.current;
    if (!element || !container) return;
    if (!element.open) element.showModal();
    const sizePreview = () => {
      // A4 apaisado a 96 CSS px por pulgada.
      const scale = Math.min(1, container.clientWidth / (297 * 96 / 25.4));
      if (scale > 0) container.style.setProperty("--service-preview-scale", String(scale));
    };
    sizePreview();
    const observer = new ResizeObserver(sizePreview);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const root = pages.current;
    if (!root) return;
    let reset = prepareServicePrint(root, setCapacities);
    let active = true;
    void document.fonts.ready.then(() => {
      if (!active) return;
      reset();
      reset = prepareServicePrint(root, setCapacities);
    });
    return () => { active = false; reset(); };
  }, [sheets, fitSingles, fontSizes, rows]);

  return (
    <dialog ref={dialog} className="service-print-dialog no-print" aria-labelledby={titleId} onClose={onClose}>
      <header className="service-print-dialog-header">
        <div>
          <h2 id={titleId}>Vista previa de impresión</h2>
          <p role="status">A4 horizontal · {sheets.length} {sheets.length === 1 ? "hoja asignada" : "hojas asignadas"}</p>
        </div>
        <button className="ghost-button" type="button" autoFocus onClick={() => dialog.current?.close()}>Cerrar</button>
      </header>
      <div className="service-print-dialog-body">
        <section className="service-print-preview" aria-label="Hojas para imprimir">
          <div ref={pages}>
            <PrintPages sheets={sheets} fitSingles={fitSingles} showLabels fontSizes={fontSizes} rows={rows} />
            {sheets.length === 0 && <p className="service-print-empty">Marcá al menos una orden para ver la hoja.</p>}
          </div>
        </section>
        <aside className="service-print-dialog-options" aria-label="Ajustes de impresión">
          <h3>Ajustes de impresión</h3>
          {capacities.map(({ key, sheet, automatic, max }) => (
            <div className="service-print-rows" key={key}>
              <PrintSizeControl label={`Renglones en blanco IN · Hoja ${sheet}`} min={0} max={max} unit="filas"
                value={Math.min(rows[key] ?? automatic, max)} buttonStep={1} resetLabel="Automático"
                onChange={count => onRowsChange({ ...rows, [key]: count })}
                onReset={rows[key] === undefined ? undefined : () => {
                  const next = { ...rows };
                  delete next[key];
                  onRowsChange(next);
                }} />
              <small className="muted">Ajuste automático · {automatic} {automatic === 1 ? "renglón" : "renglones"}.
                {max > automatic && " Si agregás más, se achica el contenido."}</small>
            </div>
          ))}
          {children}
          {!fitSingles && <p className="muted">Una orden larga puede continuar en otra hoja.</p>}
        </aside>
      </div>
      <footer className="service-print-dialog-footer">
        <button className="button" type="button" disabled={!sheets.length} onClick={() => window.print()}>Imprimir ahora</button>
      </footer>
    </dialog>
  );
}
