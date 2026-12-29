# PDF único de los permisos de trabajo (codebase `sst`)

`unificarPdfPermiso` junta la apertura y el cierre de un permiso (alturas,
caliente, eléctrico y espacios confinados) en un solo PDF. No re-dibuja: copia
las páginas. `pdf_url` y `revision_sst` no se tocan.

## Qué escribe en `formularios/{id}`

| campo | contenido |
|---|---|
| `pdf_unificado_url`, `pdf_unificado_storage_path`, `pdf_unificado_sha256` | el permiso completo (solo en estado `ok`) |
| `unificacion` | `estado` (`ok` \| `revisar`), `motivo`, claves, versión del algoritmo, fecha, apertura y cierre usados (ruta, generación, SHA-256, páginas), `apertura_vigente_url`, `aperturas_descartadas` |
| `unificacion_historial` | las 20 evaluaciones anteriores |

Ningún cliente puede escribir estos campos (reglas, PR aparte).

## Qué apertura se usa

Siempre la original, nunca una refirmada después. Candidatas:
`pdf_apertura_url` + `versiones_apertura`. Se descartan las `refirmada: true` y
las creadas en Storage después del cierre (`fecha_cierre_servidor`, si no
`fecha_cierre_dispositivo`, si no la creación del PDF de cierre). De las que
quedan, la más reciente; una `envio_atrasado` no desplaza a las demás. Si no
queda ninguna: `sin_apertura_original` y no se une nada.

## Motivos de `revisar`

`falta_apertura`, `sin_apertura_original`, `cierre_app_anterior`,
`cierre_completo_ambiguo`, `pdf_url_ajeno`, `ruta_invalida`,
`origen_no_encontrado`, `pdf_ilegible`. Son permanentes: se marcan y no se
reintentan. Un fallo de red o un 5xx sí se reintenta (hasta 24 h).

## Archivos

`permisos_unificados/{id}/{clave}/{unificado,apertura,cierre}.pdf`. Ninguna
regla de Storage cubre ese prefijo, así que los clientes solo llegan con la URL
con token que queda en el documento. Nada se sobrescribe ni se borra.

## Pruebas

```powershell
npm ci; npm --prefix functions-sst ci
npm test                      # incluye functions-sst/test
npm run test:emulator:sst     # Firestore y Storage emulados
```

## Despliegue (lo ejecuta el dueño)

Orden: primero las reglas (PR aparte), después este PR.

### 1. IAM — CUENTA PROPIETARIA

```powershell
$SA = 'permisos-pdf@neg-sst-app.iam.gserviceaccount.com'
$BUCKET = 'gs://neg-sst-app.firebasestorage.app'
gcloud iam service-accounts create permisos-pdf --display-name="PDF unico de permisos" --project=neg-sst-app
gcloud projects add-iam-policy-binding neg-sst-app --member="serviceAccount:$SA" --role=roles/datastore.user --condition=None
gcloud projects add-iam-policy-binding neg-sst-app --member="serviceAccount:$SA" --role=roles/eventarc.eventReceiver --condition=None
gcloud storage buckets add-iam-policy-binding $BUCKET --member="serviceAccount:$SA" --role=roles/storage.objectViewer
gcloud storage buckets add-iam-policy-binding $BUCKET --member="serviceAccount:$SA" --role=roles/storage.objectCreator
gcloud iam service-accounts add-iam-policy-binding $SA --member="user:<quien-despliega>" --role=roles/iam.serviceAccountUser --project=neg-sst-app
```

`objectCreator` no permite sobrescribir ni borrar.

### 2. Funciones — CUENTA NOMINAL, desde `main` actualizado

```powershell
npm --prefix functions-sst ci
.\scripts\deploy-funciones.ps1 -Codebase sst -Pr <número> -Simulacro
.\scripts\deploy-funciones.ps1 -Codebase sst -Pr <número>
```

El CLI preguntará por la política de reintentos (`retry: true`): responder que
sí. No usar `--force`.

### 3. Permiso de invocación — CUENTA PROPIETARIA, justo después

El CLI no lo pone en funciones de evento; sin él Eventarc recibe 403 (los
eventos se reintentan mientras tanto).

```powershell
gcloud run services add-iam-policy-binding unificarpdfpermiso --region=us-central1 --member="serviceAccount:permisos-pdf@neg-sst-app.iam.gserviceaccount.com" --role=roles/run.invoker --project=neg-sst-app
```

### 4. Permisos ya existentes

Desde el despliegue, cualquier escritura sobre un permiso cerrado (por ejemplo
la revisión SST) lo procesa. Para hacerlos todos de una vez:

```powershell
node functions-sst/scripts/unificar-existentes.js                 # simula (llave de LECTURA, solo GET)
node functions-sst/scripts/unificar-existentes.js --ejecutar --llave <llave-de-escritura>
```

La llave de escritura habitual es solo Datastore. Para este acto necesita,
además, leer y crear objetos en el bucket (y se retira al terminar):

```powershell
gcloud storage buckets add-iam-policy-binding gs://neg-sst-app.firebasestorage.app --member="serviceAccount:<cuenta-de-la-llave>" --role=roles/storage.objectViewer
gcloud storage buckets add-iam-policy-binding gs://neg-sst-app.firebasestorage.app --member="serviceAccount:<cuenta-de-la-llave>" --role=roles/storage.objectCreator
```

Antes de escribir deja un respaldo (documentos completos y PDF) en
`_respaldos/unificacion_<fecha>/`, fuera del repo. Ese respaldo tiene datos
personales: no se comparte ni se sube.

Restaurar:

```powershell
node functions-sst/scripts/unificar-existentes.js --restaurar <carpeta>                                  # simula
node functions-sst/scripts/unificar-existentes.js --restaurar <carpeta> --ejecutar --llave <llave>
```

Con la función desplegada, restaurar es una escritura y ella vuelve a unir:
para que la restauración se quede, primero se retira la función.
