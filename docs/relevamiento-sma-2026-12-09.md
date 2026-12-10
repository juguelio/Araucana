**Relevamiento de San Martín de los Andes y alrededores del 9 de diciembre de 2026**

Se revisaron las 27 páginas del [directorio municipal](https://sanmartindelosandes.gob.ar/alojamientos/), sus 267 fichas actuales, los 175 registros de San Martín en [Turismo Neuquén](https://turismo.neuquen.gob.ar/alojamientos/?turapi_localidad=San+Mart%C3%ADn+de+los+Andes+%2802972%29), los 80 alojamientos identificados en OpenStreetMap dentro del municipio y las 341 fichas del [listado de Welcome Argentina](https://www.welcomeargentina.com/sanmartindelosandes/alojamientos.html).

El catálogo pasa de 339 a 542 fichas. Incluye los lodges de pesca ya incorporados y los alrededores turísticos, como Lolog, Las Pendientes y Meliquina.

- Se incorporaron 200 alojamientos adicionales y dos administraciones de alquileres, identificadas como tales.
- Se enlazaron 139 nombres comerciales a fichas existentes. Generan 150 alias, porque algunas fichas comerciales agrupan varias categorías del mismo complejo. Las referencias revisadas conservan sus coordenadas.
- De las 202 fichas adicionales, 171 tienen un marcador de referencia. La posición aparece tanto en los metadatos de la página como en los datos estructurados del establecimiento y está dentro de la región. Se muestran como ubicaciones aproximadas y se confirma la entrada en el mapa.
- Las otras 31 fichas requieren ubicar el punto. No se usan centros de mapas como si fueran entradas.
- Casas Estancia Miralejos publica el mismo número como latitud y longitud. Se conserva el nombre y la dirección, con la ubicación pendiente de verificar.

El padrón municipal incorporó [Munay](https://sanmartindelosandes.gob.ar/ver-alojamiento/?id=384), en Los Tordos 310, y cambió el nombre de Catalinas Cabañas 3 a Las Catalinas Cabañas 3. Munay dispone sólo de una referencia de calle de GeoRef. Se conserva esa precisión y se debe ajustar la entrada.

[El Montañes](https://sanmartindelosandes.gob.ar/ver-alojamiento/?id=127) ya no aparece en el listado, pero su ficha individual continúa disponible y también figura en el registro provincial. Conserva su identificador y ubicación revisada. La ficha individual de Nova Omega devuelve «El alojamiento solicitado no existe». Se conserva para no perder la referencia anterior, con un aviso que pide confirmar el alojamiento antes de reservar. Esto no prueba que el establecimiento haya cerrado.

Se mantuvieron separados los homónimos con domicilios diferentes. Por ejemplo, El Montañes de avenida Koessler y Cabañas El Montañes de Meliquina, y los dos alojamientos llamados Cumelen.

Para las esquinas se utilizó nuevamente el [extracto de OpenStreetMap de Neuquén](https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf), con fecha de replicación 2026-12-09T01:04:56Z, junto con las cuadras de GeoRef. Se revisaron 962 nodos de cruce y 1.310 combinaciones normalizadas de nombres de calles. Las 3.952 consultas de comprobación en ambos órdenes devolvieron el punto esperado sin usar un geocodificador externo.

Se incorporaron las combinaciones del [acceso a la Trampa de Peces](https://www.openstreetmap.org/node/6227529721) con Federico Graeff y Teniente General Roca. El punto está sobre la vía pública y el buscador advierte que el ingreso es privado. No se incorporan cruces internos de calles privadas. También se reconocen las abreviaturas Alte., Almte. y Avda., y la escritura Curruhinca al buscar Curruhuinca.

Los scripts `survey-sma-lodgings.py`, `preload-sma-lodgings.py`, `survey-sma-additional-lodgings.py` y `build-sma-intersections.py` permiten repetir las consultas. La conciliación del listado complementario se revisa antes de incorporar alias o establecimientos para evitar mezclar homónimos. La fecha, las fuentes y la atribución están guardadas junto con los datos. El relevamiento cubre las fuentes consultadas y no constituye un padrón exhaustivo de todos los alquileres particulares.
