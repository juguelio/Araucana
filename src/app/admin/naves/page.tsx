import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import { MenuFila } from "@/components/admin-list/menu-fila";
import { Paginador } from "@/components/admin-list/paginador";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { isDateKey, localDateKey, shiftDateKey } from "@/lib/operations/day-board";
import { cargarMapaDeRecorridos } from "@/lib/operations/route-map-repository";
import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import type { CrewOptions } from "@/components/asignar-flota/service-crew-modal";
import { AsignarNave } from "./asignar-nave";
import { complianceLabel, formatoFecha } from "@/lib/vehicles/compliance";
import { leerOrdenDelListado, ordenarNaves, paginarNaves } from "@/lib/vehicles/fleet-table";
import { PAPEL_DE_VENCIMIENTO } from "@/lib/vehicles/documents";
import { cadenciaTecnica, edadDeNave, filtrarNaves, gravedadDeVencimientos, leerFiltroFlota, ordenarPorVencimientos, papelesDeNave, resumenFlota } from "@/lib/vehicles/fleet-board";
import {
  alertasDeNave,
  coincideBusqueda,
  entraEnPestana,
  estadoDeNave,
  etiquetaCortaDeNave,
  leerPestanaDeFlota,
  type PestanaDeFlota
} from "@/lib/vehicles/estado-en-flota";
import { estadoKilometraje, textoKilometraje } from "@/lib/vehicles/odometer";
import { odometroActual } from "@/lib/fleet/kilometraje";
import { AREA_LABEL, type Recorrido } from "@/lib/vehicles/ficha";
import { proximoYHoy, type ServicioDeNave } from "@/lib/vehicles/servicio-en-curso";
import { enlaceAlMapa } from "@/lib/vehicles/enlace-mapa";
import { cargarSenalesDeChoferes, cargarServiciosDeLaFlota, type SenalDelChofer } from "./servicios-de-la-flota";
import "../salidas-del-dia/route-map-view.css";
import "./naves.css";
import { papelesDeChofer } from "@/lib/fleet/papeles";

type AdminVehiclesPageProps = {
  searchParams?: Promise<{ notice?: string; ok?: string; q?: string; vista?: string; tipo?: string; papel?: string; edad?: string; uso?: string; orden?: string; dir?: string; page?: string; porPagina?: string; fecha?: string; asignar?: string }>;
};

const PESTANAS: Array<{ id: PestanaDeFlota; etiqueta: string }> = [
  { id: "todas", etiqueta: "Toda la flota" },
  { id: "activas", etiqueta: "Activas" },
  { id: "recorrido", etiqueta: "En la calle" },
  { id: "alertas", etiqueta: "Con alertas" },
  { id: "inactivas", etiqueta: "No habilitadas" }
];

const AYUDA: Record<PestanaDeFlota, string> = {
  todas: "Todas las unidades cargadas. Las pestañas son filtros que se superponen: una unidad puede estar en la calle y además tener una alerta.",
  activas: "Pueden salir hoy: activas, fuera de taller y sin alertas pendientes. Incluye las que sólo hacen traslados privados; el transporte público se ve en la columna de la unidad.",
  recorrido: "Trabajando o con señal del chofer en la calle.",
  alertas: "Ordenado por gravedad: primero lo vencido, después lo que vence en 30 días y al final lo que está al día. Rojo = vencido; amarillo = por vencer; verde = al día.",
  taller: "Daño grave o reparación en curso.",
  publico: "Unidades habilitadas para transporte público de pasajeros.",
  inactivas: "Fuera de la flota o con 15 años o más: no transportan pasajeros. Una unidad activa sin transporte público no es una inactiva."
};

function lugarCorto(lugar: string) {
  return lugar.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim() === "san martin de los andes" ? "San Martín" : lugar;
}

const numeroKm = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const horaArgentina = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });
const diaCorto = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

function cuandoSale(recorrido: Recorrido, dia: string, hoy: string) {
  const manana = new Date(new Date(`${hoy}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  const fecha = dia === hoy ? "Hoy" : dia === manana ? "Mañana" : diaCorto.format(new Date(`${dia}T00:00:00Z`)).replace(/\./g, "").replace(",", "");
  return recorrido.soloDia ? fecha : `${fecha} ${horaArgentina.format(recorrido.desde)}`;
}

function tituloCorto(recorrido: Recorrido) {
  return recorrido.titulo.split(" → ").map(lugarCorto).join(" → ");
}

function hastaCuando(servicio: ServicioDeNave) {
  return servicio.ventana ? `Ahora · hasta ${horaArgentina.format(servicio.ventana.hasta)}` : "Ahora";
}

function senalEnPalabras(senal: SenalDelChofer) {
  const hace = senal.minutos === 0 ? "recién" : `hace ${senal.minutos} min`;
  return [senal.detenido ? "Detenida" : null, senal.chofer, `señal ${hace}`].filter(Boolean).join(" · ");
}

function Dato({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <dt>{rotulo}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function textoCadencia(cadencia: ReturnType<typeof cadenciaTecnica>) {
  if (cadencia === "sin habilitación") return "Sin habilitación para pasajeros (15 años o más)";
  return cadencia ? `Cada ${cadencia}` : "Sin antigüedad cargada";
}

export default async function AdminVehiclesPage({ searchParams }: AdminVehiclesPageProps) {
  const sessionUser = await getCurrentOfficeUserOrRedirect();
  const params = await searchParams;
  const ahora = new Date();
  const pestana = leerPestanaDeFlota(params?.vista);
  const busqueda = params?.q?.trim() ?? "";
  const filtro = leerFiltroFlota({ tipo: params?.tipo, papel: params?.papel, edad: params?.edad, uso: params?.uso });
  const orden = leerOrdenDelListado({ orden: params?.orden, dir: params?.dir, page: params?.page });
  const porPagina = params?.porPagina === "todas" ? 0 : params?.porPagina === "24" ? 24 : 12;
  const hoyDia = localDateKey(ahora);
  const fechaAsignar = params?.fecha && isDateKey(params.fecha) ? params.fecha : hoyDia;
  const primerDiaAsignar = shiftDateKey(fechaAsignar, -3);
  const ultimoDiaAsignar = shiftDateKey(fechaAsignar, 3);

  const [flota, danios, servicios, senales, mapa, ocupaciones, cargas, choferes] = await Promise.all([
    prisma.vehicle.findMany({
      include: {
        _count: { select: { seats: true } },
        odometerReadings: { orderBy: { readAt: "desc" }, take: 1, select: { km: true, readAt: true } },
        // El papel subido es la otra mitad del dato: una fecha vacía con el PDF adjunto no es «No posee».
        documents: { select: { kind: true, expiresAt: true } },
        serviceSheets: { orderBy: { servicedAt: "desc" }, take: 1, select: { servicedAt: true, odometerKm: true } }
      }
    }),
    prisma.vehicleDamage.findMany({ where: { status: { not: "REPARADO" } }, select: { vehicleId: true, status: true, severity: true } }),
    cargarServiciosDeLaFlota(ahora),
    cargarSenalesDeChoferes(ahora),
    cargarMapaDeRecorridos(fechaAsignar, true),
    cargarOcupacionDelDia(primerDiaAsignar, ultimoDiaAsignar),
    // El odómetro que anota el playero en YPF: entra solo con el reporte mensual y es la fuente más
    // barata de kilometraje real de la flota.
    prisma.fuelLoad.findMany({ where: { vehicleId: { not: null }, odometerKm: { not: null } }, select: { vehicleId: true, odometerKm: true, occurredAt: true } }),
    prisma.user.findMany({ where: { isActive: true, role: "DRIVER" }, orderBy: [{ name: "asc" }, { email: "asc" }], select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } } } })
  ]);

  const serviciosSinNave = mapa.movements
    .filter((movimiento) => movimiento.firstDay === fechaAsignar && !movimiento.assignment?.units.length)
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.title.localeCompare(b.title, "es"));
  const crew: CrewOptions = {
    canEditRoutes: true,
    occupations: ocupaciones,
    firstDay: primerDiaAsignar,
    lastDay: ultimoDiaAsignar,
    vehicles: flota
      .filter((vehicle) => vehicle.isActive && vehicle.kind !== "UTILITARIO")
      .map((vehicle) => ({ id: vehicle.id, name: vehicle.name, internalNumber: vehicle.internalNumber, licensePlate: vehicle.licensePlate, seats: vehicle._count.seats })),
    drivers: choferes.map((driver) => ({ id: driver.id, label: driver.name || driver.email, email: driver.email, ...papelesDeChofer(driver) }))
  };
  const horaAsignar = fechaAsignar === hoyDia ? horaArgentina.format(ahora) : "08:00";
  const crewPara = (vehicleId: string): CrewOptions => ({
    ...crew,
    vehicles: crew.vehicles.filter((vehicle) => vehicle.id === vehicleId)
  });
  // Odómetros de YPF por nave: van todas las cargas, no el máximo, porque el km creíble sale de la
  // serie que crece y con un solo valor no se puede distinguir un km bien cargado de uno tipeado mal.
  const lecturasPorCarga = new Map<string, Array<{ km: number; at: Date }>>();
  for (const carga of cargas) {
    if (!carga.vehicleId || !carga.odometerKm) continue;
    const lista = lecturasPorCarga.get(carga.vehicleId) ?? [];
    lista.push({ km: carga.odometerKm, at: carga.occurredAt });
    lecturasPorCarga.set(carga.vehicleId, lista);
  }
  const ultimaReferenciaKm = new Map<string, Date | null>();
  for (const vehicle of flota) {
    const fechas = [vehicle.odometerReadings[0]?.readAt, vehicle.serviceSheets[0]?.servicedAt].filter(
      (fecha): fecha is Date => Boolean(fecha)
    );
    ultimaReferenciaKm.set(vehicle.id, fechas.length ? new Date(Math.max(...fechas.map((fecha) => +fecha))) : null);
  }
  const naves = ordenarNaves(
    flota.map((vehicle) => ({ ...vehicle, asientos: vehicle._count.seats })),
    "unidad",
    "asc",
    ahora
  ).map((vehicle) => {
    // Cruce de datos: lo programado en salidas, viajes especiales y aeropuerto dice si la nave está en
    // un servicio ahora; la señal del celular del chofer, si alguien la está manejando.
    const { enCurso, proximo, hoy, diaDe } = proximoYHoy(servicios.get(vehicle.id), ahora);
    const senal = senales.get(vehicle.id) ?? null;
    const datos = {
      ...vehicle,
      danios: danios.filter((danio) => danio.vehicleId === vehicle.id),
      serviciosHoy: hoy,
      enRecorrido: Boolean(enCurso),
      enMovimiento: Boolean(senal && !senal.detenido),
      ultimaReferenciaKmAt: ultimaReferenciaKm.get(vehicle.id) ?? null
    };
    const estado = estadoDeNave(datos);
    // Km de la unidad: la lectura más alta entre lo anotado en el panel y el odómetro del playero de
    // YPF. El reporte puede ser del mes pasado, así que se toma el máximo y no la última fecha.
    const lectura = vehicle.odometerReadings[0];
    const kmActual =
      odometroActual([
        ...(lectura ? [{ km: lectura.km, at: lectura.readAt }] : []),
        ...(lecturasPorCarga.get(vehicle.id) ?? [])
      ])?.km ?? null;
    const planilla = vehicle.serviceSheets[0] ?? null;
    const preventivo = estadoKilometraje({
      intervalo: vehicle.serviceIntervalKm,
      ultimoServiceKm: planilla?.odometerKm ?? null,
      ultimaLecturaKm: kmActual
    });
    const alertas = alertasDeNave(datos, ahora);
    return { vehicle, estado, alertas, enCurso, senal, proximo, proximoDia: proximo ? diaDe(proximo) : null, serviciosHoy: hoy, kmActual, preventivo };
  });

  const cuentas = Object.fromEntries(
    PESTANAS.map(({ id }) => [
      id,
      naves.filter((nave) =>
        entraEnPestana(id, nave.vehicle, nave.estado, nave.alertas.principal, edadDeNave(nave.vehicle, ahora)?.anios ?? null)
      ).length
    ])
  ) as Record<PestanaDeFlota, number>;

  const visibles = naves.filter(
    (nave) =>
      (busqueda ? true : entraEnPestana(pestana, nave.vehicle, nave.estado, nave.alertas.principal, edadDeNave(nave.vehicle, ahora)?.anios ?? null)) &&
      coincideBusqueda(nave.vehicle, busqueda)
  );
  const filtradas = (pestana === "alertas"
    ? ordenarPorVencimientos(
        filtrarNaves(
          visibles.map((nave) => nave.vehicle),
          filtro,
          ahora
        ),
        ahora
      )
    : ordenarNaves(
        filtrarNaves(
          visibles.map((nave) => nave.vehicle),
          filtro,
          ahora
        ),
        orden.orden,
        orden.dir,
        ahora
      ));
  const tamanoPagina = porPagina === 0 ? Math.max(1, filtradas.length) : porPagina;
  const pagina = paginarNaves(filtradas, orden.page, tamanoPagina);
  const porId = new Map(visibles.map((nave) => [nave.vehicle.id, nave]));
  const asientos = filtradas.reduce((total, nave) => total + nave.asientos, 0);
  const semaforo = resumenFlota(
    naves.map((nave) => nave.vehicle),
    ahora
  );

  const urlFlota = (cambios: Record<string, string | null | undefined>) => {
    const query = new URLSearchParams();
    const valores: Record<string, string | null | undefined> = {
      vista: pestana === "todas" ? null : pestana,
      q: busqueda || null,
      tipo: filtro.tipo || null,
      papel: filtro.papel || null,
      edad: filtro.edad || null,
      uso: filtro.uso || null,
      orden: orden.orden,
      dir: orden.orden ? orden.dir : null,
      page: pagina.page > 1 ? String(pagina.page) : null,
      porPagina: porPagina === 0 ? "todas" : porPagina === 24 ? "24" : null,
      ...cambios
    };
    for (const [clave, valor] of Object.entries(valores)) {
      if (valor) query.set(clave, valor);
    }
    const texto = query.toString();
    return `/admin/naves${texto ? `?${texto}` : ""}`;
  };

  const hrefPagina = (numero: number) => `${urlFlota({ page: numero === 1 ? null : String(numero) })}#flota`;
  const hrefTamano = (cantidad: number) => `${urlFlota({ porPagina: cantidad === 0 ? "todas" : String(cantidad), page: null })}#flota`;
  const selectorPorPagina = (
    <span className="naves-por-pagina">
      Por página:
      {[12, 24, 0].map((cantidad) => {
        const activo = (cantidad === 0 && porPagina === 0) || (cantidad !== 0 && porPagina === cantidad);
        return activo ? (
          <strong key={cantidad}>{cantidad === 0 ? "Todas" : cantidad}</strong>
        ) : (
          <Link key={cantidad} href={hrefTamano(cantidad)}>
            {cantidad === 0 ? "Todas" : cantidad}
          </Link>
        );
      })}
    </span>
  );
  const paginacion = (ubicacion: "arriba" | "abajo") => (
    <div className="naves-paginacion" data-ubicacion={ubicacion}>
      <Paginador superior={ubicacion === "arriba"}
        page={pagina.page}
        totalPages={pagina.totalPages}
        total={pagina.total}
        desde={pagina.desde}
        hasta={pagina.hasta}
        hrefPagina={hrefPagina}
        etiqueta="naves"
      />
      {ubicacion === "arriba" ? selectorPorPagina : null}
    </div>
  );

  return (
    <AdminShell
      role={sessionUser.role}
      title="Naves"
      notice={params?.notice ?? params?.ok}
      action={
        <div className="table-actions">
          <Link className="ghost-button" href="/admin/naves/en-vivo">
            Naves en vivo
          </Link>
          {/* Los reportes de la flota (4-dic): antes Consumos sólo se encontraba desde Contabilidad. */}
          <Link className="ghost-button" href="/admin/naves/consumos">
            Consumos
          </Link>
          <Link className="ghost-button" href="/admin/naves/kilometraje">
            Kilometraje
          </Link>
          <Link className="button" href="/admin/naves/nueva">
            Agregar nave
          </Link>
        </div>
      }
    >
      <form action="/admin/naves" method="get" className="naves-buscar" role="search">
        <label className="sr-only" htmlFor="naves-q">Buscar nave</label>
        <input id="naves-q" name="q" type="search" defaultValue={busqueda} maxLength={60} placeholder="Buscar: interno, patente o modelo" />
        <button className="button" type="submit">Buscar</button>
      </form>

      <nav className="naves-pestanas" aria-label="Estados de la flota">
        {PESTANAS.map((item) => (
          <Link
            key={item.id}
            className="naves-pestana"
            href={urlFlota({ vista: item.id === "todas" ? null : item.id, page: null })}
            aria-current={pestana === item.id && !busqueda ? "page" : undefined}
            data-alerta={item.id === "alertas" && cuentas[item.id] > 0 ? true : undefined}
          >
            {item.etiqueta}
            <span className="naves-pestana-cuenta">{cuentas[item.id]}</span>
          </Link>
        ))}
      </nav>
      <p className="naves-ayuda">{busqueda ? "Resultados de la búsqueda en toda la flota." : AYUDA[pestana]}</p>

      {pestana === "alertas" ? (
        <section className="naves-semaforo" aria-label="Semáforo de vencimientos de la flota">
          <Link href="/admin/naves?papel=vencido" data-nivel="vencido">
            <strong>{semaforo.vencidos}</strong>
            <span>Vencidos</span>
            <small>Rojo · resolver ya</small>
          </Link>
          <Link href="/admin/naves?papel=proximo" data-nivel="proximo">
            <strong>{semaforo.porVencer}</strong>
            <span>Por vencer</span>
            <small>Amarillo · próximos 30 días</small>
          </Link>
          <Link href="/admin/naves?papel=ok" data-nivel="ok">
            <strong>{semaforo.alDia}</strong>
            <span>Al día</span>
            <small>Verde · sin vencimientos próximos</small>
          </Link>
          {semaforo.sinDato > 0 ? (
            <p className="naves-semaforo-nota">{semaforo.sinDato} {semaforo.sinDato === 1 ? "nave tiene" : "naves tienen"} fechas de papeles sin cargar.</p>
          ) : null}
        </section>
      ) : null}

      <p className="naves-resumen" role="status">
        {busqueda ? <>Resultados para «{busqueda}» · </> : null}
        {filtradas.length === 0
          ? "No hay naves para mostrar."
          : `${filtradas.length} ${filtradas.length === 1 ? "nave" : "naves"} · ${asientos} asientos`}
        {busqueda ? <> · <Link href="/admin/naves">Ver todas</Link></> : null}
      </p>

      <form action="/admin/naves" method="get" className="naves-filtros" aria-label="Filtros de flota">
        {pestana !== "todas" ? <input type="hidden" name="vista" value={pestana} /> : null}
        {busqueda ? <input type="hidden" name="q" value={busqueda} /> : null}
        <label>Tipo
          <select name="tipo" defaultValue={filtro.tipo}>
            <option value="">Todos</option>
            <option value="BUS">Buses</option>
            <option value="CAMIONETA">Camionetas</option>
            <option value="UTILITARIO">Utilitarios</option>
          </select>
        </label>
        <label>Papeles
          <select name="papel" defaultValue={filtro.papel}>
            <option value="">Todos</option>
            <option value="vencido">Vencidos</option>
            <option value="proximo">Vencen en 30 días</option>
            <option value="ok">Al día</option>
          </select>
        </label>
        <label>Antigüedad
          <select name="edad" defaultValue={filtro.edad}>
            <option value="">Todas</option>
            <option value="0-10">Hasta 10 años</option>
            <option value="10-15">10 a 15 años</option>
            <option value="15+">15 años o más</option>
          </select>
        </label>
        <label>Uso
          <select name="uso" defaultValue={filtro.uso}>
            <option value="">Todos</option>
            <option value="publico">Transporte público</option>
            <option value="interno">Uso interno</option>
            <option value="no-habilitada">No habilitadas</option>
          </select>
        </label>
        <button className="button" type="submit">Aplicar</button>
        <Link className="ghost-button" href="/admin/naves">Limpiar</Link>
      </form>

      {paginacion("arriba")}
      <div id="flota" className="naves-ancla" />

      {pagina.items.length === 0 ? (
        <p className="naves-vacio">No hay naves con esos filtros.</p>
      ) : (
        <ul className="naves-lista">
          <FilasContinuas pagina={pagina.page}>{pagina.items.map((vehicle) => {
            const fila = porId.get(vehicle.id);
            if (!fila) return null;
            const { estado, alertas, enCurso, senal, proximo, proximoDia, serviciosHoy, kmActual, preventivo } = fila;
            const ficha = `/admin/naves/${vehicle.id}`;
            const nombre = vehicle.internalNumber ? `Interno ${vehicle.internalNumber}` : vehicle.name;
            const puedeAsignar = vehicle.isActive && vehicle.kind !== "UTILITARIO";
            const asignarAbierto = puedeAsignar && params?.asignar === vehicle.id;
            const edad = edadDeNave(vehicle, ahora);
            const cadencia = cadenciaTecnica(edad?.anios ?? null);
            const papeles = papelesDeNave(vehicle, ahora);
            const gravedad = gravedadDeVencimientos(vehicle, ahora);
            const nivelSemaforo =
              gravedad.nivel === "vencido"
                ? "vencido"
                : gravedad.nivel === "proximo"
                  ? "proximo"
                  : alertas.principal?.tono === "grave"
                    ? "grave"
                    : alertas.principal?.tono === "atencion"
                      ? "atencion"
                      : "ok";
            const noHabilitada =
              !vehicle.isActive ||
              (edad !== null && edad.anios >= 15);
            const alertaVisible = alertas.principal?.tono === "grave" || alertas.principal?.tono === "atencion";
            const estadoCorto = noHabilitada
              ? "No habilitada"
              : alertaVisible
                ? "Con alerta"
                : etiquetaCortaDeNave(estado);
            const tonoEstado = noHabilitada ? "normal" : alertaVisible ? alertas.principal!.tono : estado.tono;
            return (
              <li
                key={vehicle.id}
                className="naves-fila"
                data-tono={estado.tono === "grave" || alertas.principal?.tono === "grave" ? "grave" : undefined}
                data-alerta={pestana === "alertas" ? nivelSemaforo : undefined}
                data-inactiva={!vehicle.isActive || undefined}
              >
                <div className="naves-fila-resumen">
                  <Link className="naves-fila-interno" href={ficha} title={`Ver la ficha de ${nombre}`}>
                    {vehicle.internalNumber ? (
                      <>
                        <span className="naves-fila-interno-rotulo">Interno</span>
                        <strong>{vehicle.internalNumber}</strong>
                      </>
                    ) : (
                      <strong className="naves-fila-sin-interno">{vehicle.name}</strong>
                    )}
                  </Link>

                  <div className="naves-fila-unidad">
                    <Link className="naves-fila-modelo" href={ficha}>{vehicle.brand} {vehicle.model}</Link>
                    <span className="naves-fila-extra">
                      <span className="naves-fila-patente">{vehicle.licensePlate ?? "sin patente"}</span>
                      <span>{vehicle.year ?? "sin año"}</span>
                      <span>{edad ? `${edad.anios} años${edad.estimada ? " (est.)" : ""}` : "antigüedad sin dato"}</span>
                      {vehicle.asientos > 0 ? <span>{vehicle.asientos} asientos</span> : null}
                      <span className={vehicle.publicTransport ? "naves-fila-tp" : undefined}>
                        {vehicle.publicTransport ? "Transporte público" : vehicle.kind === "UTILITARIO" ? "Uso interno" : "Solo privados"}
                      </span>
                      {kmActual ? (
                        <span className="naves-fila-km" title="Odómetro que anota el playero en YPF y lecturas del panel">
                          {numeroKm.format(kmActual)} km
                        </span>
                      ) : null}
                      {preventivo.estado !== "sin-dato" ? (
                        <span className="naves-fila-service" data-estado={preventivo.estado} title={textoKilometraje(preventivo)}>
                          {preventivo.estado === "vencido"
                            ? `service vencido (${numeroKm.format(Math.abs(preventivo.faltan ?? 0))} km)`
                            : `service en ${numeroKm.format(preventivo.faltan ?? 0)} km`}
                        </span>
                      ) : vehicle.serviceIntervalKm ? (
                        <span className="naves-fila-service" data-estado="sin-dato" title="Falta el km del último service o una lectura de odómetro">
                          sin km de service
                        </span>
                      ) : null}
                    </span>
                    <Link className="naves-fila-mapa" href={enlaceAlMapa(vehicle.id)} title={`Ver ${nombre} en el mapa`}>
                      <span aria-hidden="true" className="naves-fila-mapa-pin" /> Ver en el mapa
                    </Link>
                  </div>

                  <div className="naves-fila-servicio">
                    {enCurso ? (
                      <>
                        <span className="naves-fila-area">{AREA_LABEL[enCurso.area]}</span>
                        <span className="naves-fila-cuando naves-fila-ahora">{hastaCuando(enCurso)}</span>
                        {enCurso.href ? <Link className="naves-fila-que" href={enCurso.href}>{tituloCorto(enCurso)}</Link> : <span className="naves-fila-que">{tituloCorto(enCurso)}</span>}
                      </>
                    ) : senal && !senal.detenido ? (
                      <>
                        <span className="naves-fila-cuando naves-fila-ahora">En movimiento</span>
                        <span className="naves-fila-que">Sin un servicio cargado para esta hora</span>
                      </>
                    ) : proximo && proximoDia ? (
                      <>
                        <span className="naves-fila-area">{AREA_LABEL[proximo.area]}</span>
                        <span className="naves-fila-cuando">{cuandoSale(proximo, proximoDia, hoyDia)}</span>
                        {proximo.href ? <Link className="naves-fila-que" href={proximo.href}>{tituloCorto(proximo)}</Link> : <span className="naves-fila-que">{tituloCorto(proximo)}</span>}
                      </>
                    ) : (
                      <span className="naves-fila-nada">{vehicle.isActive && vehicle.kind !== "UTILITARIO" ? "Sin servicios próximos" : "—"}</span>
                    )}
                    {senal ? <span className="naves-fila-senal" data-detenida={senal.detenido || undefined}>{senalEnPalabras(senal)}</span> : null}
                  </div>

                  <div className="naves-fila-estado">
                    <span className="pill pill-estado pill-tabla" data-tono={tonoEstado}>{estadoCorto}</span>
                    {alertas.principal ? (
                      <span className="naves-alerta" data-tono={alertas.principal.tono}>
                        {alertas.principal.etiqueta}
                        {alertas.otras > 0 ? <span className="naves-alerta-mas">+{alertas.otras}</span> : null}
                      </span>
                    ) : vehicle.isActive ? (
                      <span className="naves-fila-nada">Sin alertas</span>
                    ) : (
                      <span className="naves-fila-nada">{vehicle.notes ?? "Fuera de la flota"}</span>
                    )}
                    {!vehicle.isActive && serviciosHoy > 0 ? (
                      <span className="naves-alerta" data-tono="grave">Tiene servicios asignados estando fuera de la flota</span>
                    ) : null}
                  </div>

                  <div className="naves-fila-menu">
                    <MenuFila etiqueta={`Más opciones de ${nombre}`}>
                      {puedeAsignar ? <a className="menu-fila-item" href={`${urlFlota({ fecha: fechaAsignar, asignar: vehicle.id })}#asignar-${vehicle.id}`}>Asignar a un servicio</a> : null}
                      <Link className="menu-fila-item" href={enlaceAlMapa(vehicle.id)}>Ver en el mapa</Link>
                      <Link className="menu-fila-item" href={ficha}>Ver ficha</Link>
                      <Link className="menu-fila-item" href={`${ficha}/recorridos`}>Recorridos</Link>
                      <Link className="menu-fila-item" href={`${ficha}/vencimientos`}>Vencimientos y seguro</Link>
                      <Link className="menu-fila-item" href={`${ficha}/danios`}>Anotar un daño</Link>
                      <Link className="menu-fila-item" href={`${ficha}/editar`}>Editar nave</Link>
                    </MenuFila>
                  </div>

                  <div className="naves-fila-docs" aria-label="Vencimientos de la unidad">
                    {papeles.map((papel) => {
                      // Sin fecha en la nave pero con papel subido: se muestra el vencimiento que declara
                      // el documento; si el papel tampoco trae fecha, «falta la fecha», no «No posee».
                      const delPapel = vehicle.documents.find((documento) => documento.kind === PAPEL_DE_VENCIMIENTO[papel.tipo]) ?? null;
                      const fecha = papel.fecha ?? delPapel?.expiresAt ?? null;
                      const detalle = fecha
                        ? complianceLabel(fecha, ahora)
                        : delPapel
                          ? "Falta la fecha"
                          : "No posee";
                      return (
                      <Link key={papel.tipo} className="naves-doc" data-nivel={papel.nivel} href={`${ficha}/vencimientos`}>
                        <span className="naves-doc-tipo">{papel.tipo}</span>
                        <strong>{formatoFecha(fecha)}</strong>
                        <small>{detalle}</small>
                        {papel.tipo !== "Póliza" && cadencia && cadencia !== "sin habilitación" ? (
                          <small className="naves-doc-cadencia">Cada {cadencia}</small>
                        ) : null}
                      </Link>
                      );
                    })}
                  </div>
                </div>

                {asignarAbierto ? (
                  <AsignarNave
                    vehicleId={vehicle.id}
                    nombre={nombre}
                    movements={serviciosSinNave}
                    options={crewPara(vehicle.id)}
                    hour={horaAsignar}
                    fecha={fechaAsignar}
                    returnTo={urlFlota({ fecha: fechaAsignar })}
                  />
                ) : null}

                <details className="naves-fila-detalle">
                  <summary>Ver toda la data de {nombre}</summary>
                  <dl className="naves-detalle-grid">
                    <Dato rotulo="Estado">{estadoCorto}</Dato>
                    <Dato rotulo="Actividad">{estado.etiqueta}</Dato>
                    <Dato rotulo="Tipo">{vehicle.kind === "UTILITARIO" ? "Utilitario" : vehicle.kind === "BUS" ? "Bus" : "Camioneta"}</Dato>
                    <Dato rotulo="Año">{vehicle.year ?? "Sin dato"}</Dato>
                    <Dato rotulo="Antigüedad">{edad ? `${edad.anios} años${edad.estimada ? " (estimada por año modelo)" : ""}` : "Sin fecha de adquisición"}</Dato>
                    <Dato rotulo="Patente">{vehicle.licensePlate ?? "Sin patente"}</Dato>
                    <Dato rotulo="Lugares">{vehicle.asientos || "Sin cargar"}</Dato>
                    <Dato rotulo="Titular">{vehicle.owner ?? "Sin dato"}</Dato>
                    <Dato rotulo="Seguro">{vehicle.insurer ?? "Sin dato"}</Dato>
                    <Dato rotulo="Habilitación">{vehicle.publicTransport ? "Transporte público" : vehicle.kind === "UTILITARIO" ? "Uso interno" : "Solo traslados privados"}</Dato>
                    <Dato rotulo="Técnica / RTO">{textoCadencia(cadencia)}</Dato>
                    <Dato rotulo="RTO">{formatoFecha(vehicle.rtoDueAt)} · {complianceLabel(vehicle.rtoDueAt, ahora)}</Dato>
                    <Dato rotulo="Técnica">{formatoFecha(vehicle.technicalInspectionDueAt)} · {complianceLabel(vehicle.technicalInspectionDueAt, ahora)}</Dato>
                    <Dato rotulo="Póliza">{formatoFecha(vehicle.policyDueAt)} · {complianceLabel(vehicle.policyDueAt, ahora)}</Dato>
                    <Dato rotulo="Servicios hoy">
                      {serviciosHoy > 0
                        ? `${serviciosHoy} ${serviciosHoy === 1 ? "servicio" : "servicios"}${vehicle.isActive ? "" : " (fuera de servicio)"}`
                        : vehicle.isActive
                          ? "Sin servicios hoy"
                          : "Fuera de servicio"}
                    </Dato>
                    <Dato rotulo="Notas">{vehicle.notes ?? "—"}</Dato>
                  </dl>
                  <div className="naves-detalle-acciones">
                    <Link className="button" href={ficha}>Abrir ficha completa</Link>
                    <Link className="ghost-button" href={`${ficha}/vencimientos`}>Vencimientos</Link>
                    <Link className="ghost-button" href={`${ficha}/recorridos`}>Recorridos</Link>
                    <Link className="ghost-button" href={`${ficha}/danios`}>Daños</Link>
                    <Link className="ghost-button" href={`${ficha}/editar`}>Editar</Link>
                  </div>
                </details>
              </li>
            );
          })}</FilasContinuas>
        </ul>
      )}

      {pagina.totalPages > 1 ? paginacion("abajo") : null}
    </AdminShell>
  );
}
