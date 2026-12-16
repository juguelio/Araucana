# Planillas mensuales de referencia

Para editar por persona o descargar la nómina PDF, ver [Planilla operativa de sueldos](./planilla-operativa-sueldos.md).

Contabilidad → Sueldos → Consultar planillas mensuales. Sólo ADMIN/SUPERADMIN, incluso por URL directa. No es el importador contable ni el generador de lotes. No registra egresos ni acredita pagos. El contraste utiliza importes en centavos y sólo empareja nombres normalizados idénticos y únicos; los ambiguos quedan abiertos. Una diferencia cero en el total no prueba coincidencia fila por fila.

## Carga privada desde la plataforma (incluida en el despliegue)

1. El operador verifica qué entorno y base usa el deployment, administra en su gestor de secretos una `PAYROLL_REFERENCE_KEY` de 32 bytes aleatorios en hex y configura `PAYROLL_REFERENCE_IMPORT_ENABLED=true` sólo en el entorno autorizado. No usar variables `NEXT_PUBLIC_`, compartir la clave entre entornos ni registrarla en logs. Conservarla en el gestor de secretos para las próximas versiones; perderla o cambiarla impide leer los períodos existentes. El flag deshabilita nuevas cargas, no la lectura. No hace falta una migración nueva: se usa `AppSetting`.
2. Después de merge y deploy autorizados, verificar el SHA productivo y que una cuenta administrativa ve **Importar tres planillas de referencia**; comprobar que un rol no administrativo no puede acceder por URL directa. No copiar datos reales a previews ni a CI. No considerar habilitado live sólo porque el código está mergeado.
3. Administración elige el mes y las tres fuentes. **Simular importación** valida tipo, período y límites e informa filas, diferencia BPN y nombres a revisar **sin escribir**. Hasta 2 MiB por libro, 3 MiB entre los tres; además se limitan expansión, hojas, filas y columnas. La protección de origen de las Server Actions de Next y el guard administrativo se aplican a ambos POST.
4. Dentro de diez minutos, marcar la casilla y **Confirmar importación**. Se verifican de nuevo rol, archivos, mes y prueba firmada vinculada al administrador y al simulacro. Se guardan cifrados nombres, conceptos laborales reconocidos e importes, no originales, CBU/CUIT bancarios ni notas personales libres. No hay descarga de originales. Una única inserción por mes registra el actor y la fecha. Ante un corte, repetir con los mismos archivos; otros archivos para ese período se rechazan, incluso en cargas simultáneas.
5. Abrir el período y revisar las tres vistas y el contraste. El archivo BPN no es confirmación bancaria. Verificar los resultados en privado, sin subir evidencia identificable a tickets, telemetría o Git. La importación real la hace el administrador en el producto, nunca una ejecución directa de scripts contra producción.

## Herramienta de operador exclusiva de bases desechables

Con un Postgres de Araucana en loopback terminado en `_demo`/`_test`, `DATABASE_URL` explícita y una `PAYROLL_REFERENCE_KEY` privada de 32 bytes hexadecimales (misma clave para cargar y consultar), ejecutar desde el checkout:

```sh
npx tsx scripts/import-salary-reference.ts AAAA-MM /privado/novedades.xlsx /privado/distribucion.xlsx /privado/banco.xls
```

Verificar primero `current_database()`, dirección, puerto y directorio de Postgres. No usar el entorno de producción. Guardar la clave fuera del repo; su pérdida impide leer el histórico. El CLI no publica los archivos ni ofrece descarga. Las tres fuentes se validan antes de una inserción atómica cifrada AES-GCM en `AppSetting`. Las huellas SHA-256 de los tres archivos identifican la versión. El mismo mes con contenido diferente se rechaza sin reemplazar el original. Un cambio de formato requiere revisar el importador. No almacenar los libros junto a `public/` ni en Git.

`PAYROLL_REFERENCE_MINIMIZE=1` pseudonimiza personas y reduce notas a conceptos para una copia local. Opcionalmente el operador puede configurar `SALARY_LOCAL_PERIOD` y las rutas absolutas `SALARY_LOCAL_NOVEDADES`, `SALARY_LOCAL_DISTRIBUCION`, `SALARY_LOCAL_BPN` en el servidor local: administración puede consultar los nombres y abrir una novedad puntual; el archivo debe seguir coincidiendo con la huella importada. Los identificadores bancarios se descartan en ambos modos. No mostrar la vista original en una captura o demostración compartida.
