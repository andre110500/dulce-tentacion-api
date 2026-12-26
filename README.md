# dulce-tentacion-api

API en Node.js/Express con MongoDB (Mongoose). Para levantarla con Docker,
ver [`README.Docker.md`](README.Docker.md).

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
