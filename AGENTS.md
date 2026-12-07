<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Selectores de fecha y hora

En toda la web, usá `TemporalField` de `@/components/temporal/temporal-field` para elegir fechas, horas, fechas con hora y meses. Es el selector compartido de React Aria Components. Permite escribir o usar el calendario, trabaja en formato de 24 horas y admite minutos exactos (por ejemplo, `0810` equivale a `08:10`). Esta regla alcanza las reservas de los cinco servicios, la web pública, la vista del chofer, los modales, los filtros y los formularios administrativos.

Elegí `kind="date"`, `"time"`, `"datetime-local"` o `"month"`. Pasá `label` para asociar la etiqueta con el campo editable y `name` para enviar el valor en el formulario, `defaultValue` para valores iniciales o `value` y `onValueChange` para un campo controlado. Los valores del contrato son `YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm` y `YYYY-MM`. La conversión al huso de cada servicio corresponde a su lógica de negocio.

Aplicá los límites de cada operación con `min`, `max` y, si corresponde, `availableValues`. Usá `pickerLabel` cuando el calendario acompaña atajos de días o una agenda. Las opciones de vuelo, salida, turno o excursión conservan sus identificadores, cupos y horarios programados. La prueba de cobertura en `src/components/temporal/coverage.test.ts` controla los puntos de entrada y detecta selectores HTML nativos introducidos en la aplicación.
