import { describe, expect, it } from "vitest";
import { PAIHUEN_POINT } from "@/lib/airport/paihuen";
import type { ReservationDetailDto } from "./types";
import {
  CANCELLATION_POLICY,
  absoluteUrl,
  buildVoucher,
  diaCalendario,
  documentoDelPasajero,
  estadoDelVoucher,
  importeDelVoucher,
  lugarDeTerminal,
  voucherMessage,
  voucherPath,
  whatsappShareUrl
} from "./voucher";

/** Reserva mínima: el voucher sólo lee estos campos, así que el resto va con valores fijos. */
function reserva(overrides: Partial<ReservationDetailDto> = {}): ReservationDetailDto {
  return {
    id: "res_1",
    code: "ARC-2611-ABCDEF0123456789ABCDEF0123456789",
    shortCode: "ABCD2345",
    bookingMode: "SEATED",
    passengerCount: 2,
    status: "CONFIRMED",
    totalCents: 4800000,
    total: 48000,
    currency: "ARS",
    createdAt: new Date("2026-11-10T12:00:00.000Z"),
    route: {
      id: "route_1",
      slug: "aeropuerto-chapelco-sma",
      from: "Aeropuerto Chapelco",
      to: "San Martín de los Andes",
      via: "Ruta 40",
      description: "Traslado",
      category: "aeropuerto",
      featured: false,
      durationMin: 40,
      priceCents: 2400000,
      price: 24000,
      currency: "ARS",
      bookingMode: "SEATED"
    },
    schedule: {
      id: "schedule_1",
      route: {} as ReservationDetailDto["route"],
      departureAt: new Date("2026-06-01T12:00:00.000Z"),
      arrivalAt: new Date("2026-06-01T13:00:00.000Z"),
      status: "OPEN",
      priceCents: 2400000,
      price: 24000,
      currency: "ARS"
    },
    passenger: {
      firstName: "Mercedes",
      lastName: "Utrera",
      email: "mercedes@example.com",
      phone: "+54 9 2974 046867",
      documentType: "DNI",
      documentId: "30111222"
    },
    seatNumber: null,
    payment: {
      provider: "manual_transfer",
      status: "APPROVED",
      amountCents: 2400000,
      amount: 24000,
      currency: "ARS"
    },
    ticket: null,
    ...overrides
  };
}

describe("políticas de cancelación del voucher", () => {
  it("trae los tramos de reintegro del ejemplo del cliente", () => {
    const texto = CANCELLATION_POLICY.join("\n");
    expect(texto).toContain("48 horas");
    expect(texto).toContain("90%");
    expect(texto).toContain("80%");
    expect(texto).toContain("50%");
    expect(texto).toContain("no tiene reintegros");
    expect(texto).toContain("Centro de Esquí");
  });
});

describe("lugarDeTerminal", () => {
  // El pasajero necesita saber en qué terminal esperar y adónde baja: es lo que muestra el voucher (19-nov).
  it("los servicios regulares van de terminal a terminal", () => {
    expect(lugarDeTerminal("San Martin de los Andes")).toBe("Terminal de Ómnibus de San Martín de los Andes");
    expect(lugarDeTerminal("San Martín de los Andes")).toBe("Terminal de Ómnibus de San Martín de los Andes");
    expect(lugarDeTerminal("Villa Traful")).toBe("Terminal de Ómnibus de Villa Traful");
    expect(lugarDeTerminal("Villa La Angostura")).toBe("Terminal de Ómnibus de Villa La Angostura");
  });

  it("lo que no es una de esas localidades se imprime tal cual", () => {
    expect(lugarDeTerminal("Hua Hum")).toBe("Hua Hum");
    expect(lugarDeTerminal("Yuco")).toBe("Yuco");
    expect(lugarDeTerminal("")).toBe("");
    expect(lugarDeTerminal(null)).toBe("");
  });
});

describe("buildVoucher", () => {
  it("un viaje de ruta muestra la terminal como lugar de salida", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "SEATED",
        route: { ...reserva().route, from: "San Martin de los Andes", to: "Villa Traful" },
        dropoffStop: null
      })
    );
    expect(voucher.rows[0].inicio).toBe("Terminal de Ómnibus de San Martín de los Andes");
    expect(voucher.rows[0].fin).toBe("Terminal de Ómnibus de Villa Traful");
  });

  it("el viaje de vuelta también nombra las dos terminales", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "SEATED",
        route: { ...reserva().route, from: "Villa Traful", to: "Villa La Angostura" },
        dropoffStop: null
      })
    );
    expect(voucher.rows[0].inicio).toBe("Terminal de Ómnibus de Villa Traful");
    expect(voucher.rows[0].fin).toBe("Terminal de Ómnibus de Villa La Angostura");
  });
  it("toma fecha y horario de la salida en hora argentina", () => {
    const voucher = buildVoucher(reserva());
    expect(voucher.rows[0].fecha).toBe("01/06/2026");
    expect(voucher.rows[0].horario).toBe("09:00");
    expect(voucher.rows[0].inicio).toBe("Aeropuerto Chapelco");
    // Llega a San Martín: la columna de destino nombra la terminal, igual que la de salida (19-nov).
    expect(voucher.rows[0].fin).toBe("Terminal de Ómnibus de San Martín de los Andes");
  });

  it("no corre al día anterior una fecha de calendario", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "CHAPELCO",
        chapelcoDetails: {
          serviceDate: new Date("2026-02-01T00:00:00.000Z"),
          ascentSlot: "09:00",
          pickupName: "Hotel Caupolicán",
          pickupAddress: "Belgrano 658",
          pickupLatitude: -40.15,
          pickupLongitude: -71.35,
          pickupNotes: "Entrada por el lobby"
        }
      })
    );
    expect(voucher.rows[0].fecha).toBe("01/02/2026");
    expect(voucher.rows[0].inicio).toContain("Hotel Caupolicán");
    expect(voucher.rows[0].fin).toBe("Cerro Chapelco");
    expect(voucher.rows[0].observaciones).toContain("Entrada por el lobby");
  });

  it("respeta el sentido del traslado de aeropuerto", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        airportDetails: {
          flightNumber: "AR1657",
          direction: "ARRIVAL",
          serviceDate: new Date("2026-11-15T00:00:00.000Z"),
          pickupName: "Casa",
          pickupAddress: "Los Notros 123",
          flight: {
            scheduledAt: new Date("2026-11-15T15:45:00.000Z"),
            estimatedAt: null,
            status: "SCHEDULED"
          }
        }
      })
    );
    expect(voucher.rows[0].inicio).toBe("Aeropuerto Chapelco (CPC)");
    expect(voucher.rows[0].fin).toBe("Los Notros 123");
    expect(voucher.rows[0].fecha).toBe("15/11/2026");
    expect(voucher.rows[0].horario).toBe("12:45");
    expect(voucher.rows[0].recorrida).toBeUndefined();
    expect(voucher.rows[0].observaciones).toContain("Vuelo AR1657");
  });

  it("en un OUT demorado distingue el inicio guardado de la hora estimada del vuelo", () => {
    const [fila] = buildVoucher(reserva({
      bookingMode: "AIRPORT",
      airportDetails: {
        direction: "DEPARTURE", flightNumber: "AR1655", serviceDate: new Date("2026-11-15"),
        flight: {
          status: "DELAYED", scheduledAt: new Date("2026-11-15T15:45:00-03:00"),
          estimatedAt: new Date("2026-11-15T16:30:00-03:00"),
          pickupStartInitialAt: new Date("2026-11-15T12:37:00-03:00")
        }
      }
    })).rows;

    expect(fila.recorrida).toEqual({ fecha: "15/11/2026", horario: "12:30", estimada: true });
    expect(fila.horario).toBe("16:30");
    expect(fila.estimado).toBe(true);
  });

  it("respeta la recorrida coordinada para la noche anterior al vuelo", () => {
    const [fila] = buildVoucher(reserva({
      bookingMode: "AIRPORT",
      airportDetails: {
        direction: "DEPARTURE", flightNumber: "PRV", serviceDate: new Date("2026-11-15"),
        flight: {
          status: "SCHEDULED", scheduledAt: new Date("2026-11-15T01:15:00-03:00"), estimatedAt: null,
          pickupStartInitialAt: new Date("2026-11-14T22:45:00-03:00"),
          pickupStartOverrideAt: new Date("2026-11-14T23:10:00-03:00")
        }
      }
    })).rows;

    expect(fila.recorrida).toEqual({ fecha: "14/11/2026", horario: "23:10", estimada: false });
    expect(fila.fecha).toBe("15/11/2026");
    expect(fila.horario).toBe("01:15");
  });

  it.each(["CANCELLED", "DIVERTED", null])("omite la recorrida si el vuelo está cancelado, desviado o ausente (%s)", status => {
    const [fila] = buildVoucher(reserva({
      bookingMode: "AIRPORT",
      airportDetails: {
        direction: "DEPARTURE", flightNumber: "AR1655", serviceDate: new Date("2026-11-15"),
        flight: status ? { status, scheduledAt: new Date("2026-11-15T15:45:00-03:00"), estimatedAt: null } : null
      }
    })).rows;
    expect(fila.recorrida).toBeUndefined();
    if (!status) expect(fila.horario).toBe("A confirmar");
  });

  it("calcula el saldo con lo efectivamente registrado y no con el total", () => {
    const voucher = buildVoucher(reserva({ totalCents: 4800000 }));
    expect(voucher.totalCents).toBe(4800000);
    expect(voucher.paidCents).toBe(2400000);
    expect(voucher.balanceCents).toBe(2400000);
  });

  it("no muestra importes en una reserva sin cargo por discapacidad", () => {
    const voucher = buildVoucher(
      reserva({
        totalCents: 0,
        payment: {
          provider: "disability_document",
          status: "APPROVED",
          amountCents: 0,
          amount: 0,
          currency: "ARS"
        }
      })
    );
    expect(voucher.noCharge).toBe(true);
    expect(voucher.totalCents).toBe(0);
    expect(voucher.balanceCents).toBe(0);
  });

  it("no deja saldo negativo si el pago supera el total", () => {
    const voucher = buildVoucher(
      reserva({
        totalCents: 100000,
        payment: { provider: "manual_transfer", status: "APPROVED", amountCents: 150000, amount: 1500, currency: "ARS" }
      })
    );
    expect(voucher.balanceCents).toBe(0);
  });

  it("trae los datos del pasajero y el derivado por", () => {
    const voucher = buildVoucher(reserva({ referredBy: "Voucher Sur" }));
    expect(voucher.passengerName).toBe("Mercedes Utrera");
    expect(voucher.document).toBe("DNI 30111222");
    expect(voucher.referredBy).toBe("Voucher Sur");
  });
});

describe("documento del pasajero en el voucher (#170)", () => {
  it("imprime tipo y número cuando la reserva lo tiene", () => {
    expect(buildVoucher(reserva()).document).toBe("DNI 30111222");
  });

  it("imprime «—» cuando la reserva anterior al DNI obligatorio lo tiene vacío", () => {
    const sinDocumento = buildVoucher(
      reserva({
        passenger: { ...reserva().passenger, documentType: "DNI", documentId: "" }
      })
    );
    expect(sinDocumento.document).toBe("—");
  });

  it("no inventa el tipo cuando el número viene sin tipo", () => {
    expect(documentoDelPasajero({ documentType: "", documentId: "30111222" })).toBe("30111222");
    expect(documentoDelPasajero({ documentType: "DNI", documentId: "   " })).toBe("—");
  });
});

describe("link y mensaje del voucher", () => {
  it("arma el path con el código privado", () => {
    expect(voucherPath("ARC-2611-AAAA")).toBe("/reservas/ARC-2611-AAAA/voucher");
  });

  it("arma la URL absoluta sin duplicar la barra", () => {
    expect(absoluteUrl("/reservas/X/voucher", "https://araucana.example")).toBe("https://araucana.example/reservas/X/voucher");
    expect(absoluteUrl("/reservas/X/voucher", "https://araucana.example/")).toBe("https://araucana.example/reservas/X/voucher");
  });

  it("escribe el mensaje con el nombre, el código corto y el link", () => {
    const mensaje = voucherMessage({
      firstName: "Mercedes",
      shortCode: "ABCD-2345",
      url: "https://araucana.example/reservas/X/voucher"
    });
    expect(mensaje).toContain("Hola Mercedes");
    expect(mensaje).toContain("ABCD-2345");
    expect(mensaje).toContain("https://araucana.example/reservas/X/voucher");
  });

  it("usa un saludo neutro cuando no hay nombre", () => {
    expect(voucherMessage({ shortCode: "ABCD-2345", url: "u" }).startsWith("Hola, ")).toBe(true);
  });

  it("codifica el mensaje en el link de WhatsApp y devuelve null sin teléfono", () => {
    const link = whatsappShareUrl("+54 9 2974 046867", "Hola & chau");
    expect(link).toContain("https://wa.me/5492974046867?text=");
    expect(link).toContain(encodeURIComponent("Hola & chau"));
    expect(whatsappShareUrl("", "x")).toBeNull();
    expect(whatsappShareUrl(null, "x")).toBeNull();
  });
});

describe("formato de fechas del voucher", () => {
  it("lee las fechas de calendario en UTC", () => {
    expect(diaCalendario("2026-02-01T00:00:00.000Z")).toBe("01/02/2026");
  });

  it("traduce el estado de la reserva", () => {
    expect(estadoDelVoucher("CONFIRMED")).toBe("Confirmada");
    expect(estadoDelVoucher("CANCELLED")).toBe("Cancelada");
    expect(estadoDelVoucher("RARO")).toBe("RARO");
  });
});

// `Intl` separa el símbolo del número con un espacio duro (U+00A0): en el assert se normaliza para
// que el test hable de lo que importa —el código de moneda— y no del tipo de espacio.
const plano = (valor: string) => valor.replace(/\u00A0/g, " ");

describe("importeDelVoucher", () => {
  it("dice la moneda además del símbolo: el voucher circula fuera de la app", () => {
    expect(plano(importeDelVoucher(1200000, "ARS"))).toBe("$ 12.000 ARS");
  });

  it("no inventa el código cuando la reserva no lo trae", () => {
    expect(plano(importeDelVoucher(500000, ""))).toBe("$ 5.000 ARS");
    expect(plano(importeDelVoucher(500000, "pesos"))).toBe("$ 5.000 ARS");
  });

  it("respeta otra moneda si la reserva la tiene", () => {
    expect(importeDelVoucher(90000, "USD")).toContain("USD");
  });

  it("muestra el saldo en cero sin decimales de más", () => {
    expect(plano(importeDelVoucher(0, "ARS"))).toBe("$ 0 ARS");
  });
});

describe("buildVoucher en el ida y vuelta", () => {
  const tramo = (direction: "ARRIVAL" | "DEPARTURE", flightNumber: string, scheduledAt: string, pickupAddress: string) => ({
    flightNumber,
    direction,
    serviceDate: new Date("2026-12-15T00:00:00.000Z"),
    pickupAddress,
    pickupName: null,
    pickupNotes: null,
    flight: { scheduledAt: new Date(scheduledAt), estimatedAt: null, status: "SCHEDULED", pickupStartOverrideAt: null }
  });

  it("imprime la ida y la vuelta en la misma tabla", () => {
    // #166: el pasajero tiene que ver los dos servicios en el comprobante, no sólo el tramo que abrió.
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        airportDetails: tramo("ARRIVAL", "AR1654", "2026-12-15T15:20:00.000Z", "Mariano Moreno 829"),
        roundTripPartner: {
          code: "ARC-2611-VUELTA",
          shortCode: "VUEL1234",
          direction: "DEPARTURE",
          airport: tramo("DEPARTURE", "AR1655", "2026-12-18T18:10:00.000Z", "Los Notros 120")
        }
      })
    );

    expect(voucher.rows).toHaveLength(2);
    // ARRIVAL es el vuelo que llega: el pasajero sale del aeropuerto y va al domicilio.
    expect(voucher.rows[0].inicio).toContain("Chapelco");
    expect(voucher.rows[0].fin).toBe("Mariano Moreno 829");
    expect(voucher.rows[0].observaciones).toContain("AR1654");
    expect(voucher.rows[0].recorrida).toBeUndefined();
    // DEPARTURE es la vuelta: sale del domicilio y termina en el aeropuerto.
    expect(voucher.rows[1].inicio).toBe("Los Notros 120");
    expect(voucher.rows[1].fin).toContain("Chapelco");
    expect(voucher.rows[1].observaciones).toContain("AR1655");
    expect(voucher.rows[1].recorrida).toEqual({ fecha: "18/12/2026", horario: "12:45", estimada: true });
  });

  it("en Paihuén muestra el mismo retiro adelantado al abrir cualquiera de los dos tramos", () => {
    const ida = tramo("ARRIVAL", "AR1654", "2026-12-15T15:20:00Z", "Mariano Moreno 829");
    const vuelta = {
      ...tramo("DEPARTURE", "AR1655", "2026-12-18T18:10:00Z", "Ruta 40"),
      pickupLatitude: PAIHUEN_POINT[0], pickupLongitude: PAIHUEN_POINT[1]
    };
    for (const [actual, otro] of [[ida, vuelta], [vuelta, ida]]) {
      const voucher = buildVoucher(reserva({
        bookingMode: "AIRPORT",
        airportDetails: actual,
        roundTripPartner: { code: "ARC-2611-OTRO", shortCode: "OTRO1234", direction: otro.direction, airport: otro }
      }));
      expect(voucher.rows[1].recorrida?.horario).toBe("12:30");
    }
  });

  it("omite la recorrida en una reserva OUT cancelada", () => {
    const voucher = buildVoucher(reserva({
      bookingMode: "AIRPORT", status: "CANCELLED",
      airportDetails: tramo("DEPARTURE", "AR1655", "2026-12-18T18:10:00Z", "Los Notros 120")
    }));
    expect(voucher.rows[0].recorrida).toBeUndefined();
  });

  it.each([
    ["IN primero", "2026-12-15T12:20:00-03:00", "2026-12-18T15:10:00-03:00", ["AR1654", "AR1655"]],
    ["OUT en diciembre e IN en enero", "2027-01-04T12:20:00-03:00", "2026-12-23T15:10:00-03:00", ["AR1655", "AR1654"]],
    ["OUT más temprano el mismo día", "2026-12-23T12:20:00-03:00", "2026-12-23T08:10:00-03:00", ["AR1655", "AR1654"]]
  ] as const)("ordena ambos vouchers por fecha y hora (%s)", (_caso, horaIn, horaOut, orden) => {
    const entrada = tramo("ARRIVAL", "AR1654", horaIn, "Mariano Moreno 829");
    const salida = tramo("DEPARTURE", "AR1655", horaOut, "Los Notros 120");
    for (const [actual, otro] of [[entrada, salida], [salida, entrada]]) {
      const voucher = buildVoucher(reserva({
        bookingMode: "AIRPORT",
        airportDetails: actual,
        roundTripPartner: { code: "ARC-2611-OTRO", shortCode: "OTRO1234", direction: otro.direction, airport: otro }
      }));

      expect(voucher.rows.map((fila) => fila.observaciones)).toEqual(orden.map((vuelo) => `Vuelo ${vuelo}`));
    }
  });

  it("usa el día del servicio cuando falta el vuelo vinculado", () => {
    const entrada = {
      ...tramo("ARRIVAL", "AR1654", "2026-12-24T12:20:00-03:00", "Mariano Moreno 829"),
      serviceDate: new Date("2026-12-24"), flight: null
    };
    const salida = tramo("DEPARTURE", "AR1655", "2026-12-23T23:10:00-03:00", "Los Notros 120");
    const voucher = buildVoucher(reserva({
      bookingMode: "AIRPORT",
      airportDetails: entrada,
      roundTripPartner: { code: "ARC-2611-OTRO", shortCode: "OTRO1234", direction: salida.direction, airport: salida }
    }));

    expect(voucher.rows.map(({ fecha, horario }) => [fecha, horario])).toEqual([
      ["23/12/2026", "23:10"], ["24/12/2026", "A confirmar"]
    ]);
  });

  it("sigue mostrando un solo renglón cuando la reserva no es ida y vuelta", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        airportDetails: tramo("ARRIVAL", "AR1654", "2026-12-15T15:20:00.000Z", "Mariano Moreno 829")
      })
    );

    expect(voucher.rows).toHaveLength(1);
  });

  it("suma el valor y lo pagado de los dos tramos y muestra el código del otro", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        totalCents: 1200000,
        payment: { provider: "manual_transfer", status: "APPROVED", amountCents: 1200000, amount: 12000, currency: "ARS" },
        airportDetails: tramo("ARRIVAL", "JA3181", "2026-11-20T15:04:00.000Z", "Mariano Moreno 829"),
        roundTripPartner: {
          code: "ARC-2611-VUELTA",
          shortCode: "VUEL1234",
          status: "PENDING_PAYMENT",
          totalCents: 1200000,
          payment: { provider: "manual_transfer", status: "PENDING", amountCents: 1200000 },
          direction: "DEPARTURE",
          airport: tramo("DEPARTURE", "AR1655", "2026-11-25T16:45:00.000Z", "Los Notros 120")
        }
      })
    );

    expect(voucher.totalCents).toBe(2400000);
    expect(voucher.paidCents).toBe(1200000);
    expect(voucher.balanceCents).toBe(1200000);
    expect(voucher.partnerShortCode).toBe("VUEL1234");
  });

  it("la vuelta sin dirección sale de San Martín de los Andes, no del aeropuerto", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        airportDetails: { ...tramo("DEPARTURE", "AR1655", "2026-11-25T16:45:00.000Z", ""), pickupAddress: null }
      })
    );

    expect(voucher.rows[0].inicio).toBe("San Martín de los Andes");
    expect(voucher.rows[0].fin).toContain("Chapelco");
  });

  it("si el otro tramo se canceló, el voucher es sólo de éste", () => {
    const voucher = buildVoucher(
      reserva({
        bookingMode: "AIRPORT",
        totalCents: 1200000,
        airportDetails: tramo("ARRIVAL", "JA3181", "2026-11-20T15:04:00.000Z", "Mariano Moreno 829"),
        roundTripPartner: {
          code: "ARC-2611-VUELTA",
          shortCode: "VUEL1234",
          status: "CANCELLED",
          totalCents: 1200000,
          payment: null,
          direction: "DEPARTURE",
          airport: tramo("DEPARTURE", "AR1655", "2026-11-25T16:45:00.000Z", "Los Notros 120")
        }
      })
    );

    expect(voucher.rows).toHaveLength(1);
    expect(voucher.totalCents).toBe(1200000);
    expect(voucher.partnerShortCode).toBeNull();
  });
});
