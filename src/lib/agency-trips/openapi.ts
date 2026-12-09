import { z } from "zod";
import { agencyTripsPath, changePassengersSchema, createAgencyTripSchema, referenceSchema, widgetSessionsPath } from "./contract";

export const exampleTrip = {
  referencia: "HUA-129", pasajeros: 20, tramos: [{ origen: "Club Hualas", destino: "Cerro", salida: "2027-01-09T09:00", zona: "America/Argentina/Salta" }]
};
export const exampleChange = { clave: "HUA-129-cambio-1", pasajeros: 21 };
const ref = { in: "path", name: "referencia", required: true, schema: { type: "string" } };
const security = [{ agencyToken: [] }];
function requestBody(schema: z.ZodType, example: unknown) {
  return { required: true, content: { "application/json": { schema: z.toJSONSchema(schema, { io: "input" }), example } } };
}
const string = { type: "string" };
const integer = { type: "integer" };
const change = {
  type: "object", required: ["numero", "clave", "pasajeros", "estado", "creado", "resuelto"],
  properties: { numero: string, clave: string, pasajeros: integer, estado: { enum: ["pendiente", "sustituido", "aplicado", "rechazado"] },
    creado: { type: "string", format: "date-time" }, resuelto: { type: ["string", "null"], format: "date-time" } }
};
const legProperties = Object.fromEntries(["origen", "destino", "descripcion", "salida", "llegada", "zona", "zonaLlegada", "pais"].map(key => [key, string]));
const viaje = {
  type: "object", required: ["numero", "referencia", "pasajeros", "estado", "primeraNaveAsignada", "tramos", "pedidos"],
  properties: { numero: string, referencia: string, pasajeros: { type: ["integer", "null"] }, estado: string, primeraNaveAsignada: { type: "boolean" },
    tramos: { type: "array", items: { type: "object", properties: legProperties } }, pedidos: { type: "array", items: change } }
};
function result(description: string, withChange = false) {
  return { description, content: { "application/json": { schema: {
    type: "object", required: withChange ? ["viaje", "pedido"] : ["viaje"], properties: withChange ? { viaje, pedido: change } : { viaje }
  } } } };
}
const errors = { "400": { description: "Datos inválidos" }, "401": { description: "Credencial inválida o revocada" } };
const missing = { "404": { description: "Referencia libre dentro de esta agencia" } };
export const agencyTripPaths = {
  [widgetSessionsPath]: { post: {
    summary: "Obtener un enlace de un solo uso para el widget de la agencia", security,
    description: "El servidor de la agencia solicita un enlace por apertura. El iframe usa la URL completa, incluido el fragmento.",
    parameters: [{ in: "query", name: "referencia", required: false, schema: z.toJSONSchema(referenceSchema), example: "HUA-129" }],
    responses: {
      "201": { description: "Enlace del widget y vencimiento de la apertura", content: { "application/json": { schema: {
        type: "object", required: ["url", "vence"],
        properties: { url: { type: "string", format: "uri" }, vence: { type: "string", format: "date-time" } }
      } } } },
      ...errors
    }
  } },
  [agencyTripsPath]: { post: { summary: "Crear o recuperar el viaje de la agencia", security,
    requestBody: requestBody(createAgencyTripSchema, exampleTrip),
    responses: { "201": result("Viaje creado"), "200": result("Viaje existente, con su cantidad vigente"), ...errors } } },
  [`${agencyTripsPath}/{referencia}`]: { get: { summary: "Consultar el viaje y sus pedidos por referencia", security, parameters: [ref],
    responses: { "200": result("Estado actual"), ...errors, ...missing } } },
  [`${agencyTripsPath}/{referencia}/cambios-de-pasajeros`]: { post: { summary: "Actualizar pasajeros o pedir la revisión de Administración",
    security, parameters: [ref], requestBody: requestBody(changePassengersSchema, exampleChange),
    responses: { "200": result("Viaje y estado actual del pedido identificado por su clave", true), ...errors, ...missing,
      "409": { description: "Clave utilizada para otra cantidad de pasajeros" } } } }
};
