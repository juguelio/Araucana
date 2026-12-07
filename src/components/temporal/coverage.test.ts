import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = join(process.cwd(), "src");
const nativeTypes = new Set(["date", "time", "month", "week", "datetime", "datetime-local"]);

// Includes JSX expressions, metadata-backed inputs and literal JSX spreads.
function containsNativeType(node: ts.Node): boolean {
  if (ts.isStringLiteralLike(node)) return nativeTypes.has(node.text);
  return Boolean(ts.forEachChild(node, child => containsNativeType(child) || undefined));
}

it("todos los campos de fecha, hora y mes de la aplicación comparten selector", () => {
  const findings: string[] = [];
  for (const path of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/\.(tsx|jsx)$/.test(path) || /\.test\./.test(path)) continue;
    const filename = join(root, path);
    const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node: ts.Node) {
      const literalInput = (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(source) === "input" && node.attributes.properties.some(attr =>
          ts.isJsxAttribute(attr) && attr.name.getText(source) === "type" && attr.initializer && containsNativeType(attr.initializer));
      const nativeProps = ts.isPropertyAssignment(node) && node.name.getText(source).replace(/['"]/g, "") === "type" && containsNativeType(node.initializer);
      if (literalInput || nativeProps) {
        findings.push(relative(root, filename) + ":" + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect(findings, "Usá TemporalField para los campos de fecha y hora").toEqual([]);
});

it.each([
  "app/admin/reservas/nueva/viaje-search-bar.tsx", "app/reservar/[slug]/ida-y-vuelta/trip-search-bar.tsx",
  "app/admin/viajes-especiales/trip-itinerary.tsx", "app/admin/excursiones/ventas/nueva/venta-form.tsx",
  "app/admin/escolares/edit-page.tsx", "app/planilla/[token]/form.tsx", "components/modulo/modulo.tsx",
  "app/chofer/mi-jornada.tsx"
])("usa el selector compartido en %s", file => {
  expect(readFileSync(join(root, file), "utf8")).toContain("<TemporalField");
});
