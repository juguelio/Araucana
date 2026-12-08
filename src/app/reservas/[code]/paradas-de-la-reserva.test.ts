import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ParadasDeLaReserva } from "./paradas-de-la-reserva";

const route = { from: "San Martin de los Andes", to: "Villa Traful" };

it("identifica las terminales y conserva el enlace al punto de subida en el detalle de la reserva", () => {
  const html = renderToStaticMarkup(createElement(ParadasDeLaReserva, { reservation: { bookingMode: "SEATED", route } }));
  expect(html).toContain(">Terminal de Ómnibus de San Martín de los Andes</a>");
  expect(html).toContain('href="https://www.openstreetmap.org/?mlat=-40.16062&amp;mlon=-71.35754#map=17/-40.16062/-71.35754"');
  expect(html).toContain(">Terminal de Ómnibus de Villa Traful</a>");
  expect(html).toContain('href="https://www.openstreetmap.org/search?query=Terminal+de+%C3%93mnibus+de+Villa+Traful"');
});

it("respeta el nombre de las paradas intermedias y las localidades de los servicios contratados", () => {
  const tramo = { bookingMode: "SEATED", route, boardingStop: "Río Hermoso", dropoffStop: "Falkner" };
  const html = renderToStaticMarkup(createElement(ParadasDeLaReserva, { reservation: tramo }));
  expect(html).toContain(">Río Hermoso</a>");
  expect(html).toContain(">Falkner</a>");
  const charter = renderToStaticMarkup(createElement(ParadasDeLaReserva, { reservation: { bookingMode: "CHARTER", route } }));
  expect(charter).toContain(">San Martin de los Andes</a>");
});
