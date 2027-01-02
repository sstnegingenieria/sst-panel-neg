# PDF único de los permisos de trabajo (codebase `sst`)

`unificarPdfPermiso` junta la apertura y el cierre de un permiso (alturas,
caliente, eléctrico y espacios confinados) en un solo PDF. No re-dibuja: copia
las páginas. `pdf_url` y `revision_sst` no se tocan.

## Qué escribe en `formularios/{id}`

| campo | contenido |
|---|---|
| `pdf_unificado_url`, `pdf_unificado_storage_path`, `pdf_unificado_sha256` | el permiso completo (solo en estado `ok`) |
| `unificacion` | `estado` (`ok` \| `revisar`), `motivo`, claves, versión del algoritmo, fecha, apertura y cierre usados (ruta, generación, SHA-256, páginas), `apertura_vigente_url`, `apertura_juzgada_url`, `aperturas_descartadas`, `sello`, `aviso` |
| `unificacion_historial` | las 20 evaluaciones anteriores |

Ningún cliente puede escribir estos campos (reglas, PR aparte).

## Qué apertura se usa

Siempre la original, nunca una refirmada después. Candidatas:
`pdf_apertura_url` + `versiones_apertura`.

Se descartan las `refirmada: true` y las posteriores al cierre:

- creadas en Storage después del tope: la **menor** entre
  `fecha_cierre_servidor` y la creación del PDF de cierre (la primera la puede
  escribir el dueño del formulario, así que nunca estira el tope);
- la vigente, además, si `pdf_apertura_generada_en` es posterior a
  `fecha_cierre_dispositivo` (las dos son horas de teléfono). La creación en
  Storage nunca se compara con la hora de un teléfono: apertura y cierre pueden
  subir juntos, horas después, desde la cola. Esa marca se ignora si es
  posterior (más de 5 min) a la subida que dice el nombre del archivo vigente:
  quedó de otro PDF, como en los permisos en que se restauró el original y el
  campo siguió con la hora de la refirmada.

Si la vigente no se descarta, se usa **siempre**, y una versión con ruta
inválida o sin objeto no la bloquea. Solo si la vigente no vale se elige entre
las versiones (ahí una inservible sí deja el permiso en `revisar`): la más
reciente, dejando de últimas las `envio_atrasado` y `envio_repetido`. Si la
vigente se generó después del cierre, de las versiones solo valen las que el
nombre del archivo demuestra subidas antes (`…_<hora>.pdf` menor o igual a
`fecha_cierre_dispositivo`): puede haber dos correcciones seguidas. Si no queda
ninguna: `sin_apertura_original` y no se une nada. Una original que subió desde
la cola después de cerrar, con una corrección posterior encima, cae en este
caso y se revisa a mano.

Las correcciones posteriores al cierre no entran en el unificado (decisión del
dueño; a futuro irán como anexo fechado, que no existe todavía).

## Un unificado bueno no se retira

Con un `ok` y la misma URL de cierre, la apertura ya usada se conserva aunque
cambien las fechas del documento o la quiten de `versiones_apertura`. Solo la
reemplazan:

- que la marquen `refirmada: true` (se rehace con las que queden), o
- una `pdf_apertura_url` **nueva** que pase las reglas de arriba. Sirve para una
  corrección anterior al cierre cuyo enlace llega tarde al documento, **solo si
  su PDF ya había subido a Storage antes del tope**: si sube después (quedó en la
  cola sin señal hasta después del cierre), no entra.

Una vigente nueva que no se puede usar (no se deja leer, está cortada o
`pdf_url` apunta a otra cosa) no cuenta como juzgada: el aviso sigue y se vuelve
a mirar en la siguiente escritura (`unificacion.apertura_juzgada_url` guarda la
última que sí se juzgó).

Lo demás solo se anota en `unificacion.aviso = {motivo, detalle}`:
`falta_cierre` (el documento ya no trae el PDF de cierre), `pdf_url_ajeno`,
`origen_no_encontrado` (se borró un original), `origen_sobrescrito` (cambió en la
misma ruta) u otro motivo de `revisar`. El aviso desaparece con su causa. Si
`pdf_url` apunta a un PDF creado después del cierre, ni siquiera es aviso: se
anota en `aperturas_descartadas`.

Si el documento apunta a **otro** PDF de cierre, se evalúa de nuevo desde cero y
puede terminar en `revisar` o con otra apertura.

## Hasta dónde llega: los campos los escribe el teléfono

`pdf_apertura_url`, `pdf_cierre_url`, `versiones_apertura` (con `motivo` y
`refirmada`), `fecha_cierre_servidor`, `fecha_cierre_dispositivo`,
`pdf_apertura_generada_en` y el nombre de cada archivo los escribe la app, y el
dueño del formulario puede cambiarlos. Son indicios, no pruebas. Lo que no puede
tocar es la hora de creación y la generación de cada objeto en Storage, ni
`unificacion` (reglas, PR aparte). En concreto:

- **Antes** de la primera unión, bajar o borrar `pdf_apertura_generada_en`,
  subir `fecha_cierre_dispositivo` o nombrar un archivo con una hora anterior
  puede colar una corrección que se hizo después de cerrar pero subió antes que
  el PDF de cierre (el caso sin señal).
- El tope de Storage sale del PDF de cierre al que apunta el documento: subir un
  cierre nuevo y apuntarlo mueve el tope.
- La marca de generación se ignora si es más de 5 min posterior a la hora del
  nombre del archivo. Un teléfono con el reloj atrasado más que eso, en una
  corrección (la app le pone la marca anterior + 1), pierde esa protección y
  queda solo el tope de Storage.

Cerrar esos huecos pide que las horas las ponga el servidor desde la app.

La apertura se reconoce por **no** traer un cierre: no depende de la tabla ni de
la casilla de firma de cierre, así que vale con solo el título «CIERRE DEL
PERMISO DE TRABAJO: SE ANEXA AL FINAL AL CERRAR EL PERMISO».

## El sello

La apertura trae el recuadro de cierre en blanco. En el unificado, y solo en él,
se dibuja debajo un recuadro verde «CIERRE: VER PÁGINA X DE ESTE PDF» (X =
páginas de la apertura + 1) con la nota de que no hace parte del permiso
firmado. Los originales y el contenido de cada página no cambian.

Se pone solo si hay **un** renglón «CIERRE DEL PERMISO DE TRABAJO … PENDIENTE»
o «… EN DOCUMENTO APARTE», en la última página de la apertura, carta y sin
rotar, con los cuatro rótulos vacíos en orden y «Firma supervisor:», sin más
imagen que el logo ni texto hasta el pie. Si algo no cumple, se une **sin**
sello (nunca en coordenadas fijas y nunca es motivo de revisión).
`unificacion.sello = {estado: puesto|omitido|no_aplica, pagina, apunta_a,
motivo}`; las aperturas sin recuadro («SE ANEXA AL FINAL») son `no_aplica`.

## Motivos de `revisar`

`falta_apertura`, `sin_apertura_original`, `cierre_app_anterior`,
`cierre_completo_ambiguo`, `pdf_url_ajeno`, `ruta_invalida`,
`origen_no_encontrado`, `pdf_ilegible`. Son permanentes: se marcan y no se
reintentan. Un fallo de red o un 5xx sí se reintenta (hasta 24 h).

Un PDF sin el final del archivo (`%%EOF`, subida cortada) es `pdf_ilegible`,
aunque alguna librería alcance a abrirlo. En los cierres de la app anterior se
abre `pdf_url` una sola vez para saberlo.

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

**El emulador no aplica IAM.** Por eso, en el emulador, la función corre
vigilada y la prueba falla aunque el código se trague el error:

- Firestore (`test/guardia-firestore.js`): cualquier consulta, listado, conteo,
  `add`, `create`, `set` o borrado, y cualquier lectura o escritura de una ruta
  que no sea `formularios/{id}` del permiso del evento. IAM no acota por
  colección: **esta prueba es la única barrera**.
- Storage (`test/guardia-storage.js`): listar, borrar, copiar, mover, unir
  objetos o cambiar metadatos; solo pasan leer un objeto por su nombre y subir.

Las unitarias cubren menos: su doble de Firestore solo ofrece `get` y `update`,
pero una consulta envuelta en `try/catch`, la ruta equivocada o un uso indebido
de Storage **solo los detecta la prueba del emulador**. Por eso
**`npm run test:emulator:sst` se corre antes de cada despliegue de este
codebase**. Vigila las ramas que esas pruebas recorren: una rama nueva de la
función necesita allí su caso. El script de existentes queda fuera: corre con
otra credencial.

Corrida completa (regla 11 de `CLAUDE.md`): lee producción (solo GET, llave de
lectura), siembra los emuladores, pasa todos los permisos dos veces por el código
de la función y mide tiempo y memoria; después mide el peor caso admitido.

```powershell
npx firebase emulators:exec --project demo-neg --only firestore,storage "node functions-sst/scripts/medir-corrida.js"
```

Corrida del 29-dic-2026: 36 permisos (165 MiB de PDF), sin errores ni
reescrituras; el más lento 2,8 s de 120 s. La memoria pico varía entre corridas:
de 245 a **331 MiB** de 512 (35 % de margen en la peor). Peor caso sintético
(dos PDF de casi 25 MB): hasta 8,1 s y 299 MiB (42 % de margen). La memoria
queda por encima de la mitad.

## Despliegue (lo ejecuta el dueño)

Orden: primero las reglas (PR aparte), después este PR. La dependencia
`pdf-lib` 1.17.1 en `functions-sst/` y el rol propio de Firestore están
aprobados por el dueño (30-dic-2026).

### 1. IAM — CUENTA PROPIETARIA

El mismo bucket guarda nómina, exámenes médicos, certificaciones bancarias y
ausentismos. La cuenta de la función **no** puede tener roles de Storage sin
condición. Desde la raíz del repo:

```powershell
$SA = 'permisos-pdf@neg-sst-app.iam.gserviceaccount.com'
$BUCKET = 'gs://neg-sst-app.firebasestorage.app'

# Requisito de las condiciones: acceso uniforme. Debe responder True.
gcloud storage buckets describe $BUCKET --format="value(uniform_bucket_level_access)"

gcloud iam service-accounts create permisos-pdf --display-name="PDF unico de permisos" --project=neg-sst-app
# Rol propio de Firestore (en vez de roles/datastore.user): leer y actualizar por ruta.
# Si el rol ya existe, en vez de `create` se usa:
#   gcloud iam roles update permisosPdfFirestore --project=neg-sst-app --file=functions-sst/iam/firestore-por-ruta.yaml
gcloud iam roles create permisosPdfFirestore --project=neg-sst-app --file=functions-sst/iam/firestore-por-ruta.yaml
gcloud projects add-iam-policy-binding neg-sst-app --member="serviceAccount:$SA" --role=projects/neg-sst-app/roles/permisosPdfFirestore --condition=None
gcloud projects add-iam-policy-binding neg-sst-app --member="serviceAccount:$SA" --role=roles/eventarc.eventReceiver --condition=None
gcloud storage buckets add-iam-policy-binding $BUCKET --member="serviceAccount:$SA" --role=roles/storage.objectViewer --condition-from-file=functions-sst/iam/leer-permisos.yaml
gcloud storage buckets add-iam-policy-binding $BUCKET --member="serviceAccount:$SA" --role=roles/storage.objectCreator --condition-from-file=functions-sst/iam/crear-unificados.yaml
gcloud iam service-accounts add-iam-policy-binding $SA --member="user:<quien-despliega>" --role=roles/iam.serviceAccountUser --project=neg-sst-app

# Comprobación del rol: exactamente datastore.databases.get,
# datastore.entities.get y datastore.entities.update.
gcloud iam roles describe permisosPdfFirestore --project=neg-sst-app --format="value(includedPermissions)"

# Comprobación: solo projects/neg-sst-app/roles/permisosPdfFirestore y
# roles/eventarc.eventReceiver. Si aparece roles/datastore.user, se retira. Cualquier
# rol de Storage aquí (nivel proyecto) anula las condiciones del bucket.
gcloud projects get-iam-policy neg-sst-app --flatten="bindings[].members" --filter="bindings.members:$SA" --format="value(bindings.role)"

# Comprobación del bucket: exactamente estas dos filas, las dos con condición:
#   roles/storage.objectCreator  solo-crear-unificados
#   roles/storage.objectViewer   solo-pdf-de-permisos
# Una fila de más, o sin título de condición, es un permiso que sobra.
gcloud storage buckets get-iam-policy $BUCKET --flatten="bindings[].members" --filter="bindings.members:$SA" --format="table(bindings.role, bindings.condition.title)"
```

**Firestore: rol propio con tres permisos**
(`functions-sst/iam/firestore-por-ruta.yaml`), según la tabla de permisos por
método de la
[documentación de IAM de Firestore](https://cloud.google.com/firestore/native/docs/security/iam):

| lo que hace la función | permiso |
|---|---|
| leer `formularios/{id}`, fuera y dentro de la transacción | `datastore.entities.get` |
| confirmar la transacción: `update()`, que exige que el documento exista | `datastore.entities.update` |
| abrir y deshacer la transacción | `datastore.databases.get` |

`entities.create` no hace falta porque escribe con `update()`: una escritura sin
esa exigencia (`set()`) pediría crear **y** actualizar. La cuenta no puede listar,
consultar, crear ni borrar. **Aun así puede leer y cambiar cualquier documento de
Firestore cuya ruta conozca** (incluidos `ausentismos` y su detalle médico): IAM
no permite acotar por colección, así que quien despliegue código con esta cuenta,
o la suplante, conserva ese alcance.

Si el código de la función llega a necesitar otra operación, se cambia el YAML y
se aplica con `gcloud iam roles update permisosPdfFirestore --project=neg-sst-app
--file=functions-sst/iam/firestore-por-ruta.yaml` antes de desplegar.

Si el acceso uniforme está apagado, **no** se despliega: activarlo cambia cómo
se autoriza todo el bucket (deja de haber ACL por objeto) y lo decide el dueño.
`objectCreator` no permite sobrescribir ni borrar, y ningún rol permite listar.

Qué deja leer la condición:

| objeto | ¿lo lee? |
|---|---|
| `pdfs/…/permiso_*.pdf` (apertura, cierre, correcciones) | sí |
| `permisos_unificados/…` | sí |
| el resto de `pdfs/` (preoperacional, ATS, charlas, inspecciones, emergencias, actos, firmas PNG) | no |
| `contratistas/…/nomina/…` (documentos y exámenes), `proveedores/`, `ausentismos/`, `documentos/` y todo lo demás | no |

La condición depende de que la app siga nombrando los PDF `permiso_…pdf`
(inventario del 29-dic-2026: los 152 PDF de permisos lo cumplen). Un permiso con
otro nombre quedaría como `origen_no_encontrado`.

**Comprobar en el bucket real antes de dar por bueno el despliegue.** Sin poder
listar, Storage puede responder 403 en vez de 404 a un objeto inexistente; la
función trata ese 403 como inexistente (no se queda reintentando, deja
`Storage respondió 403` en el log y vuelve a mirar en la siguiente escritura).
Eso también significa que una condición mal puesta no da error: marca los
permisos como `origen_no_encontrado`. Con el primer permiso procesado, revisar
que quedó `ok` y que el log no tiene ese aviso.

### 2. Funciones — CUENTA NOMINAL, desde `main` actualizado

Antes de **cada** despliegue de este codebase, las pruebas del emulador en
verde (ver «Pruebas»):

```powershell
npm ci; npm --prefix functions-sst ci
npm run test:emulator:sst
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

### Comprobar el primer disparo real (antes del paso 4)

Sin probar hasta aquí, porque el emulador no aplica IAM: que esos tres permisos
bastan en el servicio real (la transacción incluida), que la condición del bucket
deja leer y crear lo debido y que Eventarc entrega el evento.

Hace falta un permiso cerrado **que todavía no tenga `unificacion`**, para que la
función llegue a escribir; por eso va antes del script de existentes. Sirve el
siguiente cierre o la revisión SST de uno ya cerrado. Comprobar:

1. El documento quedó con `unificacion` (`ok`, o `revisar` con su motivo) y, si
   quedó `ok`, el PDF abre desde el panel.
2. El log tiene la línea `unificar` de ese id y ningún error:

```powershell
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="unificarpdfpermiso" AND (severity>=WARNING OR jsonPayload.message="unificar")' --project=neg-sst-app --freshness=1h --limit=30 --format="table(timestamp, severity, jsonPayload.id, jsonPayload.resultado, jsonPayload.message, textPayload)"
```

`PERMISSION_DENIED` es el rol o su asignación (IAM tarda unos minutos en
propagar). Con `retry: true` el evento se reintenta: corregido el rol dentro de
las 24 h, se completa solo.

### 4. Permisos ya existentes

Desde el despliegue, cualquier escritura sobre un permiso cerrado (por ejemplo
la revisión SST) lo procesa. Para hacerlos todos de una vez:

```powershell
node functions-sst/scripts/unificar-existentes.js                 # simula (llave de LECTURA, solo GET)
node functions-sst/scripts/unificar-existentes.js --ejecutar --llave <llave-de-escritura>
```

La llave de escritura habitual es solo Datastore. Para este acto necesita,
además, leer y crear en el bucket, con las **mismas condiciones** de la función.
CUENTA PROPIETARIA, antes de ejecutar:

```powershell
$BUCKET = 'gs://neg-sst-app.firebasestorage.app'
$LLAVE = 'serviceAccount:<cuenta-de-la-llave>'
gcloud storage buckets add-iam-policy-binding $BUCKET --member=$LLAVE --role=roles/storage.objectViewer --condition-from-file=functions-sst/iam/leer-permisos.yaml
gcloud storage buckets add-iam-policy-binding $BUCKET --member=$LLAVE --role=roles/storage.objectCreator --condition-from-file=functions-sst/iam/crear-unificados.yaml
```

Y **retirarlo al terminar** (también si la corrida falla):

```powershell
gcloud storage buckets remove-iam-policy-binding $BUCKET --member=$LLAVE --role=roles/storage.objectViewer --condition-from-file=functions-sst/iam/leer-permisos.yaml
gcloud storage buckets remove-iam-policy-binding $BUCKET --member=$LLAVE --role=roles/storage.objectCreator --condition-from-file=functions-sst/iam/crear-unificados.yaml

# No debe imprimir nada.
gcloud storage buckets get-iam-policy $BUCKET --flatten="bindings[].members" --filter="bindings.members:<cuenta-de-la-llave>" --format="value(bindings.role)"
```

Un permiso que no se pueda leer o respaldar cuenta como fallo: no se escribe y
la corrida sigue con los demás. El script sale con código 1 si hubo fallos o si
algún id de `--ids` no existe.

Antes de escribir deja un respaldo (documentos completos y PDF) en
`_respaldos/unificacion_<fecha>/`, fuera del repo. Ese respaldo tiene datos
personales: no se comparte ni se sube.

Restaurar devuelve los campos de unificación **solo** en los documentos cuya
`unificacion` siga siendo la que escribió esa corrida (marca en `corrida.json`);
los demás se listan y se dejan como están:

```powershell
node functions-sst/scripts/unificar-existentes.js --restaurar <carpeta>                                  # simula
node functions-sst/scripts/unificar-existentes.js --restaurar <carpeta> --ejecutar --llave <llave>
```

Con la función desplegada, restaurar es una escritura y ella vuelve a unir:
para que la restauración se quede, primero se retira la función.
