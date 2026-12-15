import type { Locale } from "./config";

/**
 * Textos de la web pública. El español es la forma canónica: el tipo `Dictionary`
 * sale de acá, así que si a un idioma le falta una clave el build falla.
 */
const es = {
  meta: {
    title: "Traslados y excursiones en San Martín de los Andes | La Araucana",
    description: "Traslados puerta a puerta al Aeropuerto Chapelco, salidas a Villa Traful y Villa La Angostura y combis para grupos en San Martín de los Andes. Reservá online, desde 2009."
  },
  nav: {
    home: "Inicio",
    transfers: "Traslados",
    services: "Servicios",
    destinations: "Destinos",
    groups: "Grupos y empresas",
    about: "Nosotros",
    contact: "Contacto",
    login: "Acceder",
    profile: "Perfil",
    whatsapp: "Hablar por WhatsApp",
    menuOpen: "Abrir menú",
    menuClose: "Cerrar menú",
    menuLabel: "Navegación mobile"
  },
  hero: {
    titleA: "MUCHO MÁS QUE",
    titleB: "UN TRASLADO",
    leadA: "Vos disfrutá el viaje,",
    leadB: "nosotros nos ocupamos del camino.",
    detail: "Traslados ida y vuelta al Aeropuerto Chapelco. Conexiones con los principales centros de ski. Servicio público, privado y soluciones grupales.",
    cta: "Reservar mi traslado",
    badge: "Experiencia local",
    badgeYear: "desde 2009"
  },
  services: {
    eyebrow: "Elegí cómo viajar",
    titleA: "Tu viaje empieza",
    titleB: "acá.",
    intro: "Una forma simple, cuidada y cómoda de descubrir la Patagonia. Elegí el servicio que necesitás y nosotros nos ocupamos del resto.",
    book: "Reservar",
    ask: "Consultar",
    quote: "Cotizar servicio",
    items: [
      { title: "Traslados aeropuerto", text: "Chapelco ↔ San Martín de los Andes y otros destinos." },
      { title: "Traslados privados", text: "Puerta a puerta para viajar con comodidad y flexibilidad." },
      { title: "Excursiones y destinos", text: "Movilidad para conocer los paisajes más increíbles." },
      { title: "Grupos y empresas", text: "Soluciones para colegios, eventos, equipos y contingentes." }
    ]
  },
  featured: {
    eyebrow: "Servicio destacado",
    titleA: "Del aeropuerto",
    titleB: "a tu destino.",
    titleC: "Sin complicaciones.",
    text: "Llegás a Chapelco y nosotros nos ocupamos del resto. Traslados cómodos, seguros y coordinados para que empieces tu viaje desde el primer momento.",
    fromAirport: "Chapelco",
    fromAirportArrow: "San Martín",
    toAirportArrow: "San Martín",
    toAirport: "Chapelco",
    ctaFlight: "Reservar por vuelo",
    ctaTransfer: "Reservar traslado",
    formTitle: "Buscá tu traslado",
    formStatus: "Disponible",
    origin: "Origen",
    destination: "Destino",
    date: "Fecha",
    pickOrigin: "Elegí un origen",
    pickDestination: "Elegí un destino",
    tripType: "Tipo de viaje",
    oneWay: "Un tramo",
    roundTrip: "Ida y vuelta",
    roundTripAvailability: "Podés reservar los dos tramos juntos en los servicios de Villa Traful y del aeropuerto.",
    submit: "Ver horarios"
  },
  destinations: {
    eyebrow: "Nuestros destinos",
    titleA: "Paisajes que",
    titleB: "quedan.",
    intro: "Conocemos cada curva, cada lago y cada camino. Consultá tu traslado al destino que quieras descubrir.",
    cta: "Consultar traslado",
    items: [
      { title: "San Martín de los Andes", detail: "Lagos, bosque y montaña" },
      { title: "Chapelco", detail: "Nieve y experiencias de altura" },
      { title: "Lago Hermoso", detail: "Un refugio en la cordillera" },
      { title: "Villa La Angostura", detail: "Ruta, lago y bosque" }
    ]
  },
  promise: {
    eyebrow: "Mucho más que un traslado",
    titleA: "Viajar bien también",
    titleB: "es parte del viaje.",
    lead: "En La Araucana entendemos que el viaje empieza mucho antes de llegar al destino.",
    text: "Por eso cuidamos cada detalle: coordinación, puntualidad, confort y atención. Queremos que subas y sientas:",
    quote: "“Estoy en buenas manos.”",
    trust: ["Puntualidad", "Coordinación", "Confort", "Atención personalizada"],
    alt: "Unidad de La Araucana preparada para viajar"
  },
  fleet: {
    eyebrow: "Flota",
    titleA: "Preparada para",
    titleB: "Patagonia.",
    lead: "Unidades impecables, seguras y listas para acompañarte en cada recorrido.",
    cta: "Consultar disponibilidad",
    alt: "Paisaje nevado de la cordillera patagónica",
    captionSmall: "La ruta también es parte del viaje",
    captionBigA: "Tu próxima aventura",
    captionBigB: "viaja cómoda."
  },
  map: {
    eyebrow: "Área de operación",
    titleA: "Patagonia para",
    titleB: "descubrir.",
    intro: "Explorá algunos de los lugares donde llegamos. Mové el mapa y encontrá tu próximo destino."
  },
  trust: {
    eyebrow: "Respaldo y experiencia",
    title: "Una atención cercana para viajar con tranquilidad.",
    text: "Empresa habilitada como Agencia de Turismo Estudiantil."
  },
  final: {
    eyebrow: "Patagonia te espera",
    titleA: "El viaje",
    titleB: "es",
    accent: "ahora.",
    cta: "Empezá a viajar"
  },
  contact: {
    eyebrow: "Contacto",
    titleA: "¿A dónde vas?",
    titleB: "Nosotros te llevamos.",
    lead: "Estamos para ayudarte a organizar tu próximo traslado.",
    addressA: "Mariano Moreno 829",
    addressB: "San Martín de los Andes",
    addressC: "Todos los días · 8:30 a 21:00 hs",
    cardTitle: "Hablemos",
    instagram: "Instagram",
    directions: "Cómo llegar"
  },
  routes: {
    title: "Reservas",
    subtitle: "Reservá tu viaje.",
    allOrigins: "Todos los orígenes",
    allDestinations: "Todos los destinos",
    airportGroup: "Traslado al aeropuerto",
    days: "Días con salidas",
    pickDeparture: "Elegí tu salida",
    check: "Consultar disponibilidad",
    empty: "No encontramos rutas con esos datos.",
    emptyHint: "Probá con otro origen, destino o fecha.",
    clear: "Limpiar búsqueda"
  },
  footer: {
    logoAlt: "La Araucana Viajes",
    kicker: "La forma más cómoda de empezar tu viaje por Patagonia.",
    address: "San Martín de los Andes, Neuquén, Patagonia Argentina",
    postal: "Mariano Moreno 829 — C.P. 8370",
    transfers: "Traslados",
    services: "Servicios",
    destinations: "Destinos",
    contact: "Contacto",
    support: "Preguntas frecuentes",
    terms: "Términos y condiciones",
    privacy: "Privacidad",
    login: "Acceso al sistema",
    legal: "Empresa habilitada como Agencia de Turismo Estudiantil · Leg. 14241 · Disp. 924/05",
    travel: "Viajar",
    company: "La Araucana",
    office: "Oficina",
    book: "Reservar un viaje",
    whatsapp: "Escribinos por WhatsApp",
    excursions: "Excursiones",
    chile: "Viajes a Chile",
    phone: "Teléfono",
    instagramLabel: "Instagram de La Araucana"
  },
  weather: {
    conditions: {
      despejado: "Despejado",
      parcial: "Parcialmente nublado",
      nublado: "Nublado",
      lluvia: "Lluvia",
      nieve: "Nieve",
      tormenta: "Tormenta"
    },
    forecastLabel: "Pronóstico de los próximos 7 días",
    forecastTitle: "Próximos 7 días en San Martín de los Andes",
    forecastToday: "Hoy",
    forecastMax: "máx",
    forecastMin: "mín"
  },
  homeNueva: {
    "hero": {
      "eyebrow": "Viajamos por la Patagonia desde 2009",
      "title": "Reservá tu traslado en San Martín de los Andes.",
      "lead": "Aeropuerto Chapelco puerta a puerta, salidas programadas y combis privadas para grupos.",
      "photoAlt": "Combi de La Araucana en un mirador de la ruta, con la cordillera nevada atrás"
    },
    "booking": {
      "label": "Reservar",
      "flights": "Ver vuelos",
      "close": "Cerrar",
      "airport": "Te buscamos donde te alojás y llegás al aeropuerto a tiempo para tu vuelo.",
      "transport": "Salidas con horario fijo entre {lugares}.",
      "transportFallback": "Salidas con horario fijo por la región.",
      "special": "Una combi sólo para tu grupo, al destino que elijas.",
      "specialTag": "Te pasamos el precio",
      "from": "Desde {precio} por persona"
    },
    "excursions": {
      "eyebrow": "Excursiones · muy pronto",
      "title": "Salí a conocer la Patagonia con nosotros.",
      "cta": "Avisame cuando abran",
      "ctaMessage": "Hola, quiero que me avisen cuando abran las excursiones.",
      "soon": "Muy pronto",
      "items": [
        {
          "title": "Ruta de los 7 Lagos",
          "text": "De San Martín de los Andes a Villa La Angostura por lagos y miradores.",
          "alt": "Mirador sobre un lago rodeado de montañas"
        },
        {
          "title": "Volcán Lanín",
          "text": "Traslado grupal a la base del volcán, ida y vuelta en el día.",
          "alt": "Volcán nevado sobre un valle verde"
        },
        {
          "title": "Cascadas y lagos",
          "text": "Paseos de un día cerca de San Martín de los Andes.",
          "alt": "Cascada sobre una laguna turquesa"
        }
      ]
    },
    "trips": {
      "eyebrow": "Traslados con precio",
      "title": "Elegí tu viaje y reservá.",
      "intro": "Precios por persona. De 4 a 8 años pagan media tarifa; los menores de 4 no pagan.",
      "airportTag": "Aeropuerto",
      "routeTag": "Transporte público",
      "airportTime": "Puerta a puerta, según tu vuelo",
      "duration": "Tiempo de viaje: {tiempo}",
      "perPerson": "por persona",
      "book": "Reservar",
      "nextDeparture": "Próxima salida con lugar",
      "seeDepartures": "Ver salidas",
      "empty": "Pronto vas a ver acá los traslados con precio. Mientras tanto, escribinos por WhatsApp."
    },
    "special": {
      "eyebrow": "Viajes especiales",
      "title": "Una combi para tu grupo, a donde quieras.",
      "cta": "Pedir cotización",
      "items": [
        {
          "title": "Grupos y contingentes",
          "text": "Colegios, clubes, eventos y viajes largos, con butacas reclinables y aire acondicionado.",
          "alt": "Combi de La Araucana en la ruta"
        },
        {
          "title": "Familias y grupos chicos",
          "text": "Aeropuerto, cerro o un paseo a medida, con tu propio horario.",
          "alt": "Combi de La Araucana estacionada en un mirador"
        },
        {
          "title": "Temporada de nieve",
          "text": "Cerro Chapelco y Lago Hermoso Ski, con lugar para el equipo.",
          "alt": "Combi de La Araucana en un camino nevado"
        }
      ]
    },
    "why": {
      "eyebrow": "Por qué La Araucana",
      "title": "Te llevamos tranquilo, de la puerta al destino.",
      "reasons": [
        "Te buscamos donde estés: hotel, cabaña o domicilio.",
        "Seguimos el estado de tu vuelo y acomodamos la búsqueda.",
        "Butacas reclinables, aire acondicionado y tu equipaje incluido.",
        "Podés dejar las valijas en la oficina hasta la hora del vuelo.",
        "Reservás por la web o por WhatsApp, y te confirmamos al toque.",
        "Si suspendemos por clima o caminos, reprogramás sin costo."
      ],
      "facts": [
        {
          "value": "Desde 2009",
          "text": "viajando en la Patagonia"
        },
        {
          "value": "Todos los días",
          "text": "de 8:30 a 21:00 en la oficina"
        },
        {
          "value": "Puerta a puerta",
          "text": "en San Martín de los Andes"
        },
        {
          "value": "Leg. 14241",
          "text": "Agencia de Turismo Estudiantil habilitada"
        }
      ]
    },
    "cards": {
      "groupsTitle": "Grupos y empresas",
      "groupsText": "Colegios, clubes, eventos y contingentes. Armamos el viaje y te pasamos el precio.",
      "groupsCta": "Cotizar viaje grupal",
      "groupsMessage": "Hola, quiero consultar por un traslado grupal.",
      "chileTitle": "Viajes a Chile",
      "chileText": "Cruzá la cordillera con nosotros. Te contamos qué documentos necesitás antes de viajar.",
      "chileCta": "Ver viajes a Chile"
    },
    "contact": {
      "eyebrow": "Contacto",
      "title": "Hablemos.",
      "office": "Oficina"
    }
  },
  lang: {
    label: "Idioma",
    switchTo: "Ver el sitio en"
  }
};

export type Dictionary = typeof es;

const en: Dictionary = {
  meta: {
    title: "San Martín de los Andes transfers and tours | La Araucana",
    description: "Door-to-door transfers to Chapelco Airport, departures to Villa Traful and Villa La Angostura, and vans for groups in San Martín de los Andes. Book online, since 2009."
  },
  nav: {
    home: "Home",
    transfers: "Transfers",
    services: "Services",
    destinations: "Destinations",
    groups: "Groups & companies",
    about: "About us",
    contact: "Contact",
    login: "Sign in",
    profile: "Profile",
    whatsapp: "Chat on WhatsApp",
    menuOpen: "Open menu",
    menuClose: "Close menu",
    menuLabel: "Mobile navigation"
  },
  hero: {
    titleA: "MUCH MORE THAN",
    titleB: "A TRANSFER",
    leadA: "You enjoy the trip,",
    leadB: "we take care of the road.",
    detail: "Round-trip transfers to Chapelco Airport. Connections to the main ski resorts. Public, private and group services.",
    cta: "Book my transfer",
    badge: "Local experience",
    badgeYear: "since 2009"
  },
  services: {
    eyebrow: "Choose how to travel",
    titleA: "Your trip starts",
    titleB: "here.",
    intro: "A simple, careful and comfortable way to discover Patagonia. Pick the service you need and we handle the rest.",
    book: "Book",
    ask: "Ask",
    quote: "Request a quote",
    items: [
      { title: "Airport transfers", text: "Chapelco ↔ San Martín de los Andes and other destinations." },
      { title: "Private transfers", text: "Door to door, with comfort and flexibility." },
      { title: "Tours and destinations", text: "Transport to see the most incredible landscapes." },
      { title: "Groups & companies", text: "Solutions for schools, events, teams and large groups." }
    ]
  },
  featured: {
    eyebrow: "Featured service",
    titleA: "From the airport",
    titleB: "to your destination.",
    titleC: "Without the hassle.",
    text: "You land in Chapelco and we handle the rest. Comfortable, safe and coordinated transfers so your trip starts right away.",
    fromAirport: "Chapelco",
    fromAirportArrow: "San Martín",
    toAirportArrow: "San Martín",
    toAirport: "Chapelco",
    ctaFlight: "Book by flight",
    ctaTransfer: "Book a transfer",
    formTitle: "Find your transfer",
    formStatus: "Available",
    origin: "From",
    destination: "To",
    date: "Date",
    pickOrigin: "Choose a pickup point",
    pickDestination: "Choose a destination",
    tripType: "Trip type",
    oneWay: "One leg",
    roundTrip: "Round trip",
    roundTripAvailability: "You can book both legs together on Villa Traful and airport services.",
    submit: "See schedules"
  },
  destinations: {
    eyebrow: "Our destinations",
    titleA: "Landscapes that",
    titleB: "stay with you.",
    intro: "We know every curve, every lake and every road. Ask about the transfer to the destination you want to discover.",
    cta: "Ask about transfer",
    items: [
      { title: "San Martín de los Andes", detail: "Lakes, forest and mountains" },
      { title: "Chapelco", detail: "Snow and high-altitude experiences" },
      { title: "Lago Hermoso", detail: "A refuge in the mountains" },
      { title: "Villa La Angostura", detail: "Road, lake and forest" }
    ]
  },
  promise: {
    eyebrow: "Much more than a transfer",
    titleA: "Travelling well is also",
    titleB: "part of the trip.",
    lead: "At La Araucana we know the trip starts long before you reach your destination.",
    text: "That is why we take care of every detail: coordination, punctuality, comfort and service. We want you to get in and feel:",
    quote: "“I'm in good hands.”",
    trust: ["Punctuality", "Coordination", "Comfort", "Personal service"],
    alt: "La Araucana vehicle ready for the trip"
  },
  fleet: {
    eyebrow: "Fleet",
    titleA: "Ready for",
    titleB: "Patagonia.",
    lead: "Spotless, safe vehicles ready to join you on every route.",
    cta: "Check availability",
    alt: "Snowy landscape of the Patagonian Andes",
    captionSmall: "The road is part of the trip too",
    captionBigA: "Your next adventure",
    captionBigB: "travels in comfort."
  },
  map: {
    eyebrow: "Operating area",
    titleA: "Patagonia to",
    titleB: "discover.",
    intro: "Explore some of the places we reach. Move the map and find your next destination."
  },
  trust: {
    eyebrow: "Backing and experience",
    title: "Close, careful service so you can travel with peace of mind.",
    text: "Licensed as a Student Travel Agency."
  },
  final: {
    eyebrow: "Patagonia is waiting",
    titleA: "The trip",
    titleB: "is",
    accent: "now.",
    cta: "Start travelling"
  },
  contact: {
    eyebrow: "Contact",
    titleA: "Where are you going?",
    titleB: "We'll take you there.",
    lead: "We're here to help you plan your next transfer.",
    addressA: "Mariano Moreno 829",
    addressB: "San Martín de los Andes",
    addressC: "Every day · 8:30 am to 9:00 pm",
    cardTitle: "Let's talk",
    instagram: "Instagram",
    directions: "Get directions"
  },
  routes: {
    title: "Book",
    subtitle: "Book your trip.",
    allOrigins: "All departure points",
    allDestinations: "All destinations",
    airportGroup: "Airport transfer",
    days: "Days with departures",
    pickDeparture: "Choose your departure",
    check: "Check availability",
    empty: "No routes found with those details.",
    emptyHint: "Try another origin, destination or date.",
    clear: "Clear search"
  },
  footer: {
    logoAlt: "La Araucana Viajes",
    kicker: "The easiest way to start your trip through Patagonia.",
    address: "San Martín de los Andes, Neuquén, Argentine Patagonia",
    postal: "Mariano Moreno 829 — ZIP 8370",
    transfers: "Transfers",
    services: "Services",
    destinations: "Destinations",
    contact: "Contact",
    support: "Frequently asked questions",
    terms: "Terms and conditions",
    privacy: "Privacy",
    login: "Staff access",
    legal: "Licensed as a Student Travel Agency · Leg. 14241 · Disp. 924/05",
    travel: "Travel",
    company: "La Araucana",
    office: "Office",
    book: "Book a trip",
    whatsapp: "Message us on WhatsApp",
    excursions: "Excursions",
    chile: "Trips to Chile",
    phone: "Phone",
    instagramLabel: "La Araucana on Instagram"
  },
  weather: {
    conditions: {
      despejado: "Clear",
      parcial: "Partly cloudy",
      nublado: "Cloudy",
      lluvia: "Rain",
      nieve: "Snow",
      tormenta: "Storm"
    },
    forecastLabel: "7-day forecast",
    forecastTitle: "Next 7 days in San Martín de los Andes",
    forecastToday: "Today",
    forecastMax: "high",
    forecastMin: "low"
  },
  homeNueva: {
    "hero": {
      "eyebrow": "Travelling across Patagonia since 2009",
      "title": "Book your transfer in San Martín de los Andes.",
      "lead": "Door-to-door Chapelco Airport transfers, scheduled departures and private vans for groups.",
      "photoAlt": "La Araucana van at a roadside viewpoint, with the snowy Andes behind"
    },
    "booking": {
      "label": "Book",
      "flights": "View flights",
      "close": "Close",
      "airport": "We pick you up where you stay and get you to the airport on time for your flight.",
      "transport": "Scheduled departures between {lugares}.",
      "transportFallback": "Scheduled departures around the region.",
      "special": "A van just for your group, wherever you want to go.",
      "specialTag": "We send you a quote",
      "from": "From {precio} per person"
    },
    "excursions": {
      "eyebrow": "Excursions · coming soon",
      "title": "Explore Patagonia with us.",
      "cta": "Let me know when they open",
      "ctaMessage": "Hi, please let me know when excursions open.",
      "soon": "Coming soon",
      "items": [
        {
          "title": "Seven Lakes Route",
          "text": "From San Martín de los Andes to Villa La Angostura through lakes and viewpoints.",
          "alt": "Viewpoint over a lake surrounded by mountains"
        },
        {
          "title": "Lanín Volcano",
          "text": "Group transfer to the base of the volcano, there and back in a day.",
          "alt": "Snow-capped volcano over a green valley"
        },
        {
          "title": "Waterfalls and lakes",
          "text": "Day trips near San Martín de los Andes.",
          "alt": "Waterfall over a turquoise lagoon"
        }
      ]
    },
    "trips": {
      "eyebrow": "Transfers with prices",
      "title": "Pick your trip and book.",
      "intro": "Prices per person. Ages 4 to 8 pay half fare; under 4 ride free.",
      "airportTag": "Airport",
      "routeTag": "Public transport",
      "airportTime": "Door to door, based on your flight",
      "duration": "Travel time: {tiempo}",
      "perPerson": "per person",
      "book": "Book",
      "nextDeparture": "Next available departure",
      "seeDepartures": "See departures",
      "empty": "Transfers with prices will show up here soon. In the meantime, message us on WhatsApp."
    },
    "special": {
      "eyebrow": "Private trips",
      "title": "A van for your group, wherever you want.",
      "cta": "Ask for a quote",
      "items": [
        {
          "title": "Groups",
          "text": "Schools, clubs, events and long trips, with reclining seats and air conditioning.",
          "alt": "La Araucana van on the road"
        },
        {
          "title": "Families and small groups",
          "text": "Airport, ski resort or a custom outing, on your own schedule.",
          "alt": "La Araucana van parked at a viewpoint"
        },
        {
          "title": "Ski season",
          "text": "Cerro Chapelco and Lago Hermoso Ski, with room for your gear.",
          "alt": "La Araucana van on a snowy road"
        }
      ]
    },
    "why": {
      "eyebrow": "Why La Araucana",
      "title": "A calm ride, from your door to your destination.",
      "reasons": [
        "We pick you up wherever you are: hotel, cabin or home.",
        "We follow your flight status and adjust the pickup.",
        "Reclining seats, air conditioning and luggage included.",
        "You can leave your bags at our office until flight time.",
        "Book online or on WhatsApp, and we confirm right away.",
        "If we cancel due to weather or roads, you reschedule for free."
      ],
      "facts": [
        {
          "value": "Since 2009",
          "text": "traveling across Patagonia"
        },
        {
          "value": "Every day",
          "text": "8:30 am to 9:00 pm at the office"
        },
        {
          "value": "Door to door",
          "text": "in San Martín de los Andes"
        },
        {
          "value": "Reg. 14241",
          "text": "Licensed student travel agency"
        }
      ]
    },
    "cards": {
      "groupsTitle": "Groups and companies",
      "groupsText": "Schools, clubs, events and tour groups. We plan the trip and send you a quote.",
      "groupsCta": "Get a group quote",
      "groupsMessage": "Hi, I'd like to ask about a group transfer.",
      "chileTitle": "Trips to Chile",
      "chileText": "Cross the Andes with us. We tell you which documents you need before you travel.",
      "chileCta": "See trips to Chile"
    },
    "contact": {
      "eyebrow": "Contact",
      "title": "Let's talk.",
      "office": "Office"
    }
  },
  lang: {
    label: "Language",
    switchTo: "View the site in"
  }
};

const pt: Dictionary = {
  meta: {
    title: "Transfers e passeios em San Martín de los Andes | La Araucana",
    description: "Transfers porta a porta ao Aeroporto Chapelco, saídas para Villa Traful e Villa La Angostura e vans para grupos em San Martín de los Andes. Reserve online, desde 2009."
  },
  nav: {
    home: "Início",
    transfers: "Transfers",
    services: "Serviços",
    destinations: "Destinos",
    groups: "Grupos e empresas",
    about: "Sobre nós",
    contact: "Contato",
    login: "Entrar",
    profile: "Perfil",
    whatsapp: "Falar no WhatsApp",
    menuOpen: "Abrir menu",
    menuClose: "Fechar menu",
    menuLabel: "Navegação mobile"
  },
  hero: {
    titleA: "MUITO MAIS QUE",
    titleB: "UM TRANSFER",
    leadA: "Você aproveita a viagem,",
    leadB: "nós cuidamos do caminho.",
    detail: "Transfers de ida e volta ao Aeroporto Chapelco. Conexões com os principais centros de esqui. Serviço público, privado e soluções para grupos.",
    cta: "Reservar meu transfer",
    badge: "Experiência local",
    badgeYear: "desde 2009"
  },
  services: {
    eyebrow: "Escolha como viajar",
    titleA: "Sua viagem começa",
    titleB: "aqui.",
    intro: "Um jeito simples, cuidadoso e confortável de descobrir a Patagônia. Escolha o serviço que precisa e nós cuidamos do resto.",
    book: "Reservar",
    ask: "Consultar",
    quote: "Pedir orçamento",
    items: [
      { title: "Transfers de aeroporto", text: "Chapelco ↔ San Martín de los Andes e outros destinos." },
      { title: "Transfers privados", text: "De porta a porta, com conforto e flexibilidade." },
      { title: "Passeios e destinos", text: "Transporte para conhecer as paisagens mais incríveis." },
      { title: "Grupos e empresas", text: "Soluções para escolas, eventos, equipes e grupos grandes." }
    ]
  },
  featured: {
    eyebrow: "Serviço em destaque",
    titleA: "Do aeroporto",
    titleB: "ao seu destino.",
    titleC: "Sem complicações.",
    text: "Você chega em Chapelco e nós cuidamos do resto. Transfers confortáveis, seguros e coordenados para começar a viagem desde o primeiro momento.",
    fromAirport: "Chapelco",
    fromAirportArrow: "San Martín",
    toAirportArrow: "San Martín",
    toAirport: "Chapelco",
    ctaFlight: "Reservar por voo",
    ctaTransfer: "Reservar transfer",
    formTitle: "Encontre seu transfer",
    formStatus: "Disponível",
    origin: "Origem",
    destination: "Destino",
    date: "Data",
    pickOrigin: "Escolha uma origem",
    pickDestination: "Escolha um destino",
    tripType: "Tipo de viagem",
    oneWay: "Um trecho",
    roundTrip: "Ida e volta",
    roundTripAvailability: "Você pode reservar os dois trechos juntos nos serviços de Villa Traful e do aeroporto.",
    submit: "Ver horários"
  },
  destinations: {
    eyebrow: "Nossos destinos",
    titleA: "Paisagens que",
    titleB: "ficam.",
    intro: "Conhecemos cada curva, cada lago e cada caminho. Consulte o transfer para o destino que quer descobrir.",
    cta: "Consultar transfer",
    items: [
      { title: "San Martín de los Andes", detail: "Lagos, floresta e montanha" },
      { title: "Chapelco", detail: "Neve e experiências de altitude" },
      { title: "Lago Hermoso", detail: "Um refúgio na cordilheira" },
      { title: "Villa La Angostura", detail: "Estrada, lago e floresta" }
    ]
  },
  promise: {
    eyebrow: "Muito mais que um transfer",
    titleA: "Viajar bem também",
    titleB: "faz parte da viagem.",
    lead: "Na La Araucana entendemos que a viagem começa muito antes de chegar ao destino.",
    text: "Por isso cuidamos de cada detalhe: coordenação, pontualidade, conforto e atendimento. Queremos que você entre e sinta:",
    quote: "“Estou em boas mãos.”",
    trust: ["Pontualidade", "Coordenação", "Conforto", "Atendimento personalizado"],
    alt: "Veículo da La Araucana pronto para viajar"
  },
  fleet: {
    eyebrow: "Frota",
    titleA: "Preparada para",
    titleB: "a Patagônia.",
    lead: "Veículos impecáveis, seguros e prontos para acompanhar você em cada trajeto.",
    cta: "Consultar disponibilidade",
    alt: "Paisagem nevada da cordilheira patagônica",
    captionSmall: "A estrada também faz parte da viagem",
    captionBigA: "Sua próxima aventura",
    captionBigB: "viaja confortável."
  },
  map: {
    eyebrow: "Área de operação",
    titleA: "Patagônia para",
    titleB: "descobrir.",
    intro: "Explore alguns dos lugares onde chegamos. Mova o mapa e encontre seu próximo destino."
  },
  trust: {
    eyebrow: "Confiança e experiência",
    title: "Um atendimento próximo para viajar com tranquilidade.",
    text: "Empresa habilitada como Agência de Turismo Estudantil."
  },
  final: {
    eyebrow: "A Patagônia espera por você",
    titleA: "A viagem",
    titleB: "é",
    accent: "agora.",
    cta: "Comece a viajar"
  },
  contact: {
    eyebrow: "Contato",
    titleA: "Para onde você vai?",
    titleB: "Nós levamos você.",
    lead: "Estamos aqui para ajudar a organizar seu próximo transfer.",
    addressA: "Mariano Moreno 829",
    addressB: "San Martín de los Andes",
    addressC: "Todos os dias · 8h30 às 21h",
    cardTitle: "Vamos conversar",
    instagram: "Instagram",
    directions: "Como chegar"
  },
  routes: {
    title: "Reservas",
    subtitle: "Reserve sua viagem.",
    allOrigins: "Todas as origens",
    allDestinations: "Todos os destinos",
    airportGroup: "Traslado ao aeroporto",
    days: "Dias com saídas",
    pickDeparture: "Escolha sua saída",
    check: "Consultar disponibilidade",
    empty: "Não encontramos rotas com esses dados.",
    emptyHint: "Tente outra origem, destino ou data.",
    clear: "Limpar busca"
  },
  footer: {
    logoAlt: "La Araucana Viajes",
    kicker: "O jeito mais confortável de começar sua viagem pela Patagônia.",
    address: "San Martín de los Andes, Neuquén, Patagônia argentina",
    postal: "Mariano Moreno 829 — CEP 8370",
    transfers: "Transfers",
    services: "Serviços",
    destinations: "Destinos",
    contact: "Contato",
    support: "Perguntas frequentes",
    terms: "Termos e condições",
    privacy: "Privacidade",
    login: "Acesso ao sistema",
    legal: "Empresa habilitada como Agência de Turismo Estudantil · Leg. 14241 · Disp. 924/05",
    travel: "Viajar",
    company: "La Araucana",
    office: "Escritório",
    book: "Reservar uma viagem",
    whatsapp: "Fale conosco no WhatsApp",
    excursions: "Passeios",
    chile: "Viagens ao Chile",
    phone: "Telefone",
    instagramLabel: "La Araucana no Instagram"
  },
  weather: {
    conditions: {
      despejado: "Céu limpo",
      parcial: "Parcialmente nublado",
      nublado: "Nublado",
      lluvia: "Chuva",
      nieve: "Neve",
      tormenta: "Tempestade"
    },
    forecastLabel: "Previsão dos próximos 7 dias",
    forecastTitle: "Próximos 7 dias em San Martín de los Andes",
    forecastToday: "Hoje",
    forecastMax: "máx",
    forecastMin: "mín"
  },
  homeNueva: {
    "hero": {
      "eyebrow": "Viajando pela Patagônia desde 2009",
      "title": "Reserve seu transfer em San Martín de los Andes.",
      "lead": "Aeroporto Chapelco porta a porta, saídas programadas e vans privativas para grupos.",
      "photoAlt": "Van da La Araucana em um mirante da estrada, com a cordilheira nevada ao fundo"
    },
    "booking": {
      "label": "Reservar",
      "flights": "Ver voos",
      "close": "Fechar",
      "airport": "Buscamos você onde está hospedado e você chega ao aeroporto a tempo para o seu voo.",
      "transport": "Saídas com horário fixo entre {lugares}.",
      "transportFallback": "Saídas com horário fixo pela região.",
      "special": "Uma van só para o seu grupo, para o destino que você escolher.",
      "specialTag": "Enviamos o orçamento",
      "from": "A partir de {precio} por pessoa"
    },
    "excursions": {
      "eyebrow": "Passeios · em breve",
      "title": "Conheça a Patagônia com a gente.",
      "cta": "Quero ser avisado",
      "ctaMessage": "Olá, quero ser avisado quando os passeios abrirem.",
      "soon": "Em breve",
      "items": [
        {
          "title": "Rota dos 7 Lagos",
          "text": "De San Martín de los Andes a Villa La Angostura por lagos e mirantes.",
          "alt": "Mirante sobre um lago cercado de montanhas"
        },
        {
          "title": "Vulcão Lanín",
          "text": "Transfer em grupo até a base do vulcão, ida e volta no mesmo dia.",
          "alt": "Vulcão nevado sobre um vale verde"
        },
        {
          "title": "Cachoeiras e lagos",
          "text": "Passeios de um dia perto de San Martín de los Andes.",
          "alt": "Cachoeira sobre uma lagoa turquesa"
        }
      ]
    },
    "trips": {
      "eyebrow": "Transfers com preço",
      "title": "Escolha sua viagem e reserve.",
      "intro": "Preços por pessoa. De 4 a 8 anos pagam meia tarifa; menores de 4 não pagam.",
      "airportTag": "Aeroporto",
      "routeTag": "Transporte público",
      "airportTime": "Porta a porta, conforme o seu voo",
      "duration": "Tempo de viagem: {tiempo}",
      "perPerson": "por pessoa",
      "book": "Reservar",
      "nextDeparture": "Próxima saída com vagas",
      "seeDepartures": "Ver saídas",
      "empty": "Em breve você verá aqui os transfers com preço. Enquanto isso, fale com a gente pelo WhatsApp."
    },
    "special": {
      "eyebrow": "Viagens especiais",
      "title": "Uma van para o seu grupo, para onde quiser.",
      "cta": "Pedir orçamento",
      "items": [
        {
          "title": "Grupos",
          "text": "Escolas, clubes, eventos e viagens longas, com poltronas reclináveis e ar-condicionado.",
          "alt": "Van da La Araucana na estrada"
        },
        {
          "title": "Famílias e grupos pequenos",
          "text": "Aeroporto, estação de esqui ou um passeio sob medida, no seu horário.",
          "alt": "Van da La Araucana estacionada em um mirante"
        },
        {
          "title": "Temporada de neve",
          "text": "Cerro Chapelco e Lago Hermoso Ski, com espaço para o equipamento.",
          "alt": "Van da La Araucana em uma estrada com neve"
        }
      ]
    },
    "why": {
      "eyebrow": "Por que La Araucana",
      "title": "Levamos você com tranquilidade, da porta ao destino.",
      "reasons": [
        "Buscamos você onde estiver: hotel, cabana ou casa.",
        "Acompanhamos o status do seu voo e ajustamos a busca.",
        "Poltronas reclináveis, ar-condicionado e bagagem incluída.",
        "Você pode deixar as malas no escritório até a hora do voo.",
        "Reserve pelo site ou pelo WhatsApp e confirmamos na hora.",
        "Se cancelarmos por clima ou estradas, você remarca sem custo."
      ],
      "facts": [
        {
          "value": "Desde 2009",
          "text": "viajando pela Patagônia"
        },
        {
          "value": "Todos os dias",
          "text": "das 8:30 às 21:00 no escritório"
        },
        {
          "value": "Porta a porta",
          "text": "em San Martín de los Andes"
        },
        {
          "value": "Leg. 14241",
          "text": "Agência de turismo estudantil habilitada"
        }
      ]
    },
    "cards": {
      "groupsTitle": "Grupos e empresas",
      "groupsText": "Escolas, clubes, eventos e grupos. Montamos a viagem e enviamos o orçamento.",
      "groupsCta": "Pedir orçamento para grupo",
      "groupsMessage": "Olá, quero consultar sobre um transfer em grupo.",
      "chileTitle": "Viagens ao Chile",
      "chileText": "Atravesse a cordilheira com a gente. Contamos quais documentos você precisa antes de viajar.",
      "chileCta": "Ver viagens ao Chile"
    },
    "contact": {
      "eyebrow": "Contato",
      "title": "Vamos conversar.",
      "office": "Escritório"
    }
  },
  lang: {
    label: "Idioma",
    switchTo: "Ver o site em"
  }
};

const DICTIONARIES: Record<Locale, Dictionary> = { es, en, pt };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES.es;
}

export { es as spanishDictionary };
