# dulce-tentacion-api

API en Node.js/Express con MongoDB (Mongoose). Para levantarla con Docker,
ver [`README.Docker.md`](README.Docker.md).

## Tests y pre-commit

Los tests usan el runner integrado de Node (`node:test`). Las dependencias de
test (`supertest` y `mongodb-memory-server`) están solo en `devDependencies`,
así que no se instalan en producción (`npm ci --omit=dev`).

```bash
npm test                 # corre tests unitarios + integración
npm run test:unit        # solo tests unitarios (rápidos, sin Mongo)
npm run test:integration # solo tests de integración con Mongo en memoria
npm run test:watch
```

### Tests de integración y base de datos de test

`test/integration.test.js` levanta la app completa con Express y una base
MongoDB descartable en memoria (`mongodb-memory-server`). Esa base:

- Se crea al empezar el archivo de test y se apaga/borra al terminar.
- No lee ni usa `MONGODB_URI` / `DEV_DB_URL` del `.env`: la URI de la base en
  memoria se inyecta en el proceso de test antes de cargar `app.js`.
- Nunca toca la base real de desarrollo ni la de producción.
- La primera vez que se corre puede descargar el binario de MongoDB y dejarlo
  cacheado en la máquina; después funciona sin red.
- Corre con `NODE_ENV=test`, por lo que `POST /users/signup` está habilitado
  (igual que en desarrollo) para poder probar el flujo de login/JWT.

Los tests de integración cubren las rutas reales de `app.js`: `/status`,
`/users`, `/discounts`, `/products`, `/carousel`, `/generic` y el handler 404,
incluyendo validaciones, autenticación JWT, persistencia y normalización de
datos en Mongoose.

### Pre-commit

El hook `.githooks/pre-commit` corre `npm test` antes de cada commit y lo
aborta si algo falla. Para activarlo en un clon nuevo alcanza con `npm install`
(el script `prepare` configura `core.hooksPath`), o manualmente:

```bash
git config core.hooksPath .githooks
```

## Estado del local (Abierto/Cerrado) para la web

El bot de WhatsApp y su control por Telegram publican el estado del local en
`PUT /status`; la página web de Gatsby lo lee desde `GET /status` cada 30 s.

- `GET /status` (público): combina el horario normal (zona horaria
  `America/Argentina/Buenos_Aires` + feriados) con el override manual
  (`mode: auto | open | closed`, `expiresAt`) y devuelve `isOpen`, `mode`,
  `nextOpenAt`, `closesAt`, `updatedAt`, `source`, `timezone`.
- `PUT /status` (protegido con `Authorization: Bearer <STORE_STATUS_TOKEN>`):
  recibe `{ mode, expiresAt, source }`. Para `open`/`closed`, `expiresAt` es
  obligatorio (epoch ms); los overrides vencidos se normalizan a `auto`.
- Variable nueva en la API: `STORE_STATUS_TOKEN` (si falta, el `PUT` responde
  503). Tiene que ser el mismo valor que en el `.env` del bot.
- El token de escritura no se expone en la web: solo lo usa el bot/control
  desde la PC (llamada server-to-server, no necesita CORS).
- `CLIENTSCORS_ALLOWED_ORIGINS` acepta varios orígenes separados por coma
  (con o sin espacios). El dominio de la web de Gatsby tiene que estar ahí
  para que el navegador pueda leer `GET /status`; el dominio de la PC del bot
  no hace falta porque el bot no corre en un navegador.
- La lógica de horario/feriados está en `utils/storeSchedule.js` y
  `config/holidays-2026.json`. Es la misma que usa el bot
  (`config/schedule.js` / `holidays-2026.json`): si se cambia el horario o se
  agregan feriados, actualizar ambos lados.
- El documento singleton se guarda en Mongo (colección `storestatuses`,
  `_id: "store-status"`). Si la PC del bot está apagada, la API sigue
  calculando el horario normal y dejando de aplicar overrides vencidos.

## Backup y restauración de la base de datos

Se agregaron scripts para guardar una copia completa de MongoDB y poder
restaurarla si algo sale mal (un seed incorrecto, una migración, un borrado
accidental). No requieren `mongodump`/`mongorestore` ni paquetes nuevos:
usan el driver `mongodb` que ya trae Mongoose.

```bash
# Backup
npm run db:backup

# Restaurar: primero dry-run (muestra el plan, no escribe nada)
npm run db:restore -- backups/<timestamp>

# Restaurar de verdad
npm run db:restore -- backups/<timestamp> --yes
```

La guía completa de uso (modos, opciones y precauciones) está en
[`BACKUP.md`](BACKUP.md).

### Qué hace cada cambio

- **`scripts/backupDb.js`** (`npm run db:backup`): exporta todas las
  colecciones (excepto las del sistema) a `backups/<timestamp>/`, un archivo
  NDJSON por colección. Escribe primero en una carpeta temporal y la renombra
  al terminar, así un backup interrumpido nunca se confunde con uno válido.
  Acepta `--output=<dir>` y `--uri=<mongodb-uri>`; por defecto lee
  `MONGODB_URI`/`DEV_DB_URL` del `.env`, igual que la app.
- **`scripts/restoreDb.js`** (`npm run db:restore`): restaura un backup
  verificando antes el SHA-256 de cada archivo contra el manifiesto (si un
  archivo fue alterado, aborta sin tocar la DB). Sin `--yes` es dry-run.
  El modo por defecto reemplaza solo las colecciones presentes en el backup;
  `--merge` hace upsert por `_id` sin borrar nada. Antes de modificar el
  destino crea automáticamente un backup de seguridad
  (`backups/<timestamp>-pre-restore/`), así el propio restore es reversible.
  Permite restaurar en otra DB con `--uri=` o `TARGET_MONGODB_URI`.
- **`scripts/lib/mongoBackup.js`**: lógica compartida de backup/restore —
  conexión, guardado en Extended JSON canónico (preserva tipos BSON como
  `ObjectId`, `Date` y enteros largos al restaurar), manifiesto con conteos
  e índices, y recreación de los índices. Nunca guarda ni imprime
  credenciales: la URI se muestra enmascarada.
- **`package.json`**: se agregaron los comandos `db:backup` y `db:restore`.
- **`.gitignore`**: `backups/` quedó ignorado, porque los backups contienen
  datos reales (incluida la colección `users`) y no deben commitearse.
- **`compose.yaml`**: el servicio `database` ahora persiste sus datos en el
  volumen nombrado `db-data`. Antes el Mongo de Docker no tenía volumen, así
  que recrear el contenedor perdía la base local.
- **`app.js`**: se quitó un `console.log(mongoDB)` que imprimía la URI
  completa con usuario y contraseña en cada arranque.
- **`BACKUP.md`**: documentación de uso de todo lo anterior.

### Precauciones

- Un backup guardado en la misma máquina no alcanza: copiá `backups/`
  periódicamente a otro lugar (disco externo, nube). Si se pierde el
  servidor, el backup local se pierde con él.
- Los backups automáticos de Atlas no vienen activados por defecto en un
  clúster gratuito (M0): Atlas ofrece una suscripción opcional paga (en
  preview privada, de disponibilidad gradual) con un snapshot diario y
  retención de los últimos 4. Sin esa suscripción, conviene ejecutar
  `npm run db:backup` manualmente o en forma programada, en especial antes
  de migraciones o seeds.
- La restauración carga cada colección en memoria; para el tamaño actual de
  esta DB no es un problema.
