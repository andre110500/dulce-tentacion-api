# Backup y restauración de la base de datos

La base es MongoDB. Los scripts `db:backup` / `db:restore` usan el driver ya
instalado (`mongodb`), no requieren `mongodump`/`mongorestore` ni paquetes
nuevos, y funcionan igual contra MongoDB Atlas o el MongoDB local de Docker.

## Hacer un backup

```bash
npm run db:backup
```

- Usa `MONGODB_URI` (o `DEV_DB_URL`) del `.env`, igual que la app.
- Crea `backups/<YYYY-MM-DD_HH-mm-ss>/` con un archivo `.json` (NDJSON) por
  colección y un `manifest.json` con la fecha, el nombre de la DB, la cantidad
  de documentos por colección, los índices y el SHA-256 de cada archivo.
- Los tipos BSON (`ObjectId`, `Date`, enteros largos, etc.) se guardan en
  Extended JSON canónico, así la restauración los recrea exactamente.
- Opciones: `--output=<dir>`, `--uri=<mongodb-uri>`, o la variable
  `BACKUP_DIR` para cambiar la carpeta destino.
- No se guardan credenciales en el manifiesto ni se imprimen en consola.

## Restaurar

```bash
# 1. Ver qué se restauraría (dry-run, no escribe nada)
npm run db:restore -- backups/<timestamp>

# 2. Restaurar de verdad (reemplaza las colecciones del backup)
npm run db:restore -- backups/<timestamp> --yes
```

- Sin `--yes` es siempre dry-run: muestra el plan y no toca la DB.
- El modo por defecto (`replace`) borra y recrea **solo** las colecciones que
  están en el backup; las demás quedan intactas.
- `--merge` en vez de reemplazar hace upsert por `_id`: restaura documentos
  modificados/borrados sin borrar nada de lo que haya en el destino.
- Antes de escribir, se verifica el SHA-256 de cada archivo contra el
  manifiesto; si un archivo fue alterado, se aborta sin tocar la DB.
- Antes de restaurar se hace automáticamente un backup de seguridad del
  estado actual en `backups/<timestamp>-pre-restore/` (omitible con
  `--no-safety-backup`), así el restore también es reversible.

### Restaurar en otra base (ej. probar en local)

```bash
npm run db:restore -- backups/<timestamp> --yes \
  --uri=mongodb://localhost:27017/dulce-tentacion
# o: TARGET_MONGODB_URI=... npm run db:restore -- backups/<timestamp> --yes
```

## Notas importantes

- `backups/` está en `.gitignore`: los backups contienen datos reales
  (incluye la colección `users`). **No los commitees.**
- Un backup en la misma máquina no alcanza: copiá la carpeta `backups/`
  periódicamente a otro lugar (disco externo, nube, etc.). Si se pierde el
  servidor, el backup local se pierde con él.
- Los backups automáticos de Atlas no vienen activados por defecto en un
  clúster gratuito (M0): Atlas ofrece una suscripción opcional paga (en
  preview privada, de disponibilidad gradual) con un snapshot diario y
  retención de los últimos 4. Sin esa suscripción, conviene correr
  `npm run db:backup` de forma manual o programada (cron/tarea), en
  especial antes de migraciones o seeds destructivos.
- En Docker, el servicio `database` ahora persiste los datos en el volumen
  `db-data`; antes los datos se perdían al recrear el contenedor.
- Limitación: la restauración carga cada colección en memoria. Para el
  tamaño actual de esta DB no es un problema; si algún día crece mucho,
  migrar a `mongodump`/`mongorestore`.
