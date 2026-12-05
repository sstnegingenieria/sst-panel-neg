# La sesión con la cuenta propietaria — un solo guion, en orden

*Preparado el 4-dic-2026 por la instrucción 05 del buzón. **Nada de este
documento se ejecutó.** Es la secuencia completa para hacerlo todo de una
sentada con Giovanny.*

Este guion **reemplaza** a `docs/sentada-actos-radar.md` como plan del día: ese
se escribió el 14-nov para una sentada más corta (censo + deploy + cuatro
actos) y sigue siendo la referencia detallada de cada acto, pero no incluye la
cuenta de servicio de la obligación ni el turno de reglas. Lo que aquí se
resume, allá está explicado; donde los dos difieran, manda este.

---

## LO PRIMERO: las tres credenciales, y por qué nunca van juntas

Es lo único que hay que leer dos veces. Confundirlas ya pasó una vez y el
guardia del script de deploy lo atrapó.

| | LEER | DESPLEGAR | ADMINISTRAR / ESCRIBIR DATOS |
|---|---|---|---|
| qué es | un **archivo** de llave, no una sesión | una **sesión** de Giovanny | una **sesión** de la cuenta propietaria |
| comando | `--llave <ruta>` | `npx firebase login` | `gcloud auth application-default login` · `gcloud auth login` |
| identidad | la llave de **solo LECTURA** | **la nominal** de Giovanny | la **propietaria** del proyecto (hoy, la compartida) |
| para qué sirve acá | el censo del paso 3.0 | pasos 3 y 2 (reglas y funciones) | pasos 1 (IAM) y 4 (actos de datos) |
| cierre | no hay: no se abrió nada | `npx firebase logout` | `gcloud auth application-default revoke` |

> ### ⛔ LAS DOS SESIONES NUNCA ABIERTAS A LA VEZ
> La del paso 1 se cierra antes de abrir la del 2; la del 2 antes de la del 4.
> No es ceremonia: con las dos abiertas, cuál firma el acto depende de en qué
> orden quedaron las credenciales por defecto, y eso no se ve en pantalla. En
> el incidente del 25-nov la cuenta nominal asumió capacidades que no tenía y
> el acto murió a mitad de camino.

**Y la trampa que las conecta:** la llave de lectura se pasa con `--llave`,
**nunca** por `GOOGLE_APPLICATION_CREDENTIALS`. Esa variable *gana* sobre las
credenciales por defecto, así que un acto del paso 4 correría con otra
identidad sin avisar. Los actos **abortan** si la encuentran puesta — que
aborten es lo correcto. Límpiala antes del paso 4, siempre:

```bash
unset GOOGLE_APPLICATION_CREDENTIALS          # Git Bash
Remove-Item Env:GOOGLE_APPLICATION_CREDENTIALS -ErrorAction SilentlyContinue   # PowerShell
```

**En qué consola.** Los comandos `gcloud` y `node` están escritos para **Git
Bash** (por `unset` y por el prefijo `AUTOR_UID=… node …`, que en PowerShell no
existe: el acto arrancaría **sin autor** y su guarda lo rechazaría). Los `.ps1`
se corren en PowerShell. Cada bloque dice cuál.

**Lo que hay que tener a mano antes de empezar:** el **UID** de Giovanny (no el
correo) — Firebase Console → Authentication → su fila → «User UID». Queda
firmado en cada documento que los actos tocan y se escribe cuatro veces.

---

## PASO 0 · LOS MERGES QUE ESTE GUION DA POR HECHOS

Cada paso de abajo necesita código que hoy **no está en `main`**. Sin el merge,
el comando responde que no encuentra el archivo. Se mergean desde GitHub —una
persona mira y aprueba; ninguna sesión lo hace sola— y después:

```bash
cd "C:\apps\APLICACION SST\sst-panel-web"
git checkout main && git pull --ff-only
```

| para el paso | hace falta | qué trae |
|---|---|---|
| 1 y 2 | **#304** `radar/obligacion-cierre` | la cuenta `avisos-licitacion@` declarada en el código, la función `avisarCierreLicitaciones`, el bloque de `firestore.rules` de `avisos_licitacion` y el paso 2-bis de `deploy-funciones.ps1` |
| 2 | **este PR** (correcciones del radar) | piso + cancelaciones + refresco + territorio + festivos |
| 4 | **`sentada-actos`** (#279) | `functions-radar/acto.mjs` y los cuatro actos `1a/1b/1c/3b` |

El censo del paso 3.0 **ya está en `main`** (`scripts/sigp/censo-ventana-radar.mjs`,
entró con #283 el 3-dic): no necesita ningún merge. Verificado en el árbol, no
supuesto — la primera versión de esta tabla lo listaba como pendiente y era
falso.

> **#304 hoy NO se puede mergear.** Su despliegue de Vercel está en `failure` y
> la causa está diagnosticada: `src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts`
> importa `../../../../functions-radar/src/adminPruebas`, y eso arrastra
> `functions-radar/src/*.ts` al programa de `tsc` de la raíz, donde
> `firebase-admin` y `firebase-functions` no están instalados. Reproducido en
> un clon limpio: `npm ci` en verde y `npm run build` en **exit 2** con nueve
> `TS2307` y cuatro `TS7006`. Mientras eso no se arregle, **el paso 1 y el
> paso 2 de este guion no tienen código que desplegar.**

Verificación de que el paso 0 quedó completo:

```bash
git log --oneline -1
ls functions-radar/actos functions-radar/acto.mjs
ls scripts/sigp/censo-ventana-radar.mjs      # este ya está en main
grep -n "avisos-licitacion@" functions-radar/src/obligacion.ts
grep -n "avisos_licitacion" firestore.rules
```

Tiene que listar los cuatro actos, el runner, el censo, la cuenta en el código
y el bloque en las reglas. Si falta alguno, ese merge no entró y su paso no se
puede correr.

---

# PASO 1 · CREAR `avisos-licitacion@` Y SUS PERMISOS

### 🔑 CUENTA PROPIETARIA · Git Bash · son **TRES** actos, no uno

Crear cuentas de servicio y asignar roles es administración de
infraestructura, y eso lo hace la cuenta propietaria del proyecto (cap. 10 de
`CLAUDE.md`). No la nominal de quien despliega, y no la llave de escritura de
datos.

```bash
gcloud auth login            # elegir la cuenta PROPIETARIA en el navegador
gcloud config set project neg-sst-app
```

```bash
# 1 · la cuenta dedicada de la obligación (PROPIA, no la del radar)
gcloud iam service-accounts create avisos-licitacion \
  --display-name="Avisos de cierre de licitacion (CF programada del punto 6)" \
  --project=neg-sst-app

# 2 · su ÚNICO rol: Firestore, nada más
gcloud projects add-iam-policy-binding neg-sst-app \
  --member="serviceAccount:avisos-licitacion@neg-sst-app.iam.gserviceaccount.com" \
  --role="roles/datastore.user"

# 3 · que quien despliega pueda "actuar como" ella
gcloud iam service-accounts add-iam-policy-binding \
  avisos-licitacion@neg-sst-app.iam.gserviceaccount.com \
  --member="user:giovanny.montes@negingenieria.com" \
  --role="roles/iam.serviceAccountUser" \
  --project=neg-sst-app
```

**Por qué los tres juntos y no solo el primero:** el chequeo automático del
deploy dice que la cuenta EXISTE y que puedes adjuntarla, pero **no** que tenga
su rol (leer la política IAM del proyecto pide un permiso que
`roles/cloudfunctions.developer` no trae). Una cuenta creada **sin** rol
despliega bien y la función muere en su primera corrida con
`PERMISSION_DENIED`, a las 07:00 y sin nadie mirando.

El `run.invoker` **no se concede a mano**: lo concede el CLI acotado al
servicio, derivándolo de la cuenta declarada en el código.

### Verificación — que no quede en «quedó creada»

```bash
# que exista
gcloud iam service-accounts describe \
  avisos-licitacion@neg-sst-app.iam.gserviceaccount.com --project=neg-sst-app

# que tenga EXACTAMENTE un rol de proyecto: datastore.user
gcloud projects get-iam-policy neg-sst-app \
  --flatten="bindings[].members" \
  --filter="bindings.members:avisos-licitacion@neg-sst-app.iam.gserviceaccount.com" \
  --format="table(bindings.role)"

# que Giovanny pueda actuar como ella
gcloud iam service-accounts get-iam-policy \
  avisos-licitacion@neg-sst-app.iam.gserviceaccount.com \
  --project=neg-sst-app --format="table(bindings.role,bindings.members)"
```

La primera tabla tiene que traer **una sola fila**, `roles/datastore.user`. Si
trae `roles/editor` o cualquier otra, **parar**: la cuenta quedó con más
permiso del que debe y eso se corrige antes de seguir.

### 🔒 CIERRE DEL PASO 1 — obligatorio antes del paso 2

```bash
gcloud auth revoke --all
```

---

# PASO 2 · EL TURNO DE REGLAS CON SST

### 🔑 SESIÓN NOMINAL DE GIOVANNY · PowerShell

**Esto va antes del deploy de funciones, y eso es un cambio respecto de
`docs/obligacion-cierre-despliegue.md`,** que lo ponía al final porque la regla
«no tiene ventana que cerrar». Sigue siendo cierto que no es prerequisito de
nada: `avisos_licitacion` es colección nueva, el bloque solo **concede lectura**
a quien gestiona licitaciones y **niega toda escritura de cliente**, y hasta que
se despliegue la cubre el CATCH-ALL, que deniega todo — o sea que el estado
previo es *más* restrictivo, no menos. La función escribe con Admin SDK, así que
la obligación **funciona sin la regla**.

Va antes por una razón de agenda, no técnica: **el turno de reglas es el único
paso que depende de otra persona.** Si SST no está disponible ese día, mejor
saberlo con la sesión apenas abierta que después de haber desplegado.

> ⛔ **Las reglas se publican SOLO con `scripts/deploy-reglas.ps1`**, nunca con
> `firebase deploy` directo. El script anexa su fila a
> `docs/bitacora-deploys.md` con `AppendAllText`; un deploy a mano deja las
> reglas cambiadas y la bitácora mintiendo.

### 2.a · El diff, antes de pedirle el turno a nadie

```powershell
npx firebase login
git --no-pager diff origin/main...HEAD -- firestore.rules
```

Lo que tiene que mostrar: **solo** el bloque de `avisos_licitacion`. Si aparece
cualquier otra `match`, **parar** — ese es el momento de verlo, no después.
Y confirmar que lo de SST no se movió:

```powershell
git --no-pager diff origin/main...HEAD --stat -- firestore.rules
```

### 2.b · Acordar el turno con SST y publicar

El turno existe porque `firestore.rules` es **un solo archivo compartido** con
el subsistema SST: publicar las reglas publica también lo que SST tenga sin
desplegar. Hay que confirmar con SST que su parte está como ellos la quieren
antes de apretar.

```powershell
.\scripts\deploy-reglas.ps1
```

### Verificación

```powershell
Get-Content docs/bitacora-deploys.md -Tail 3
```

La última fila tiene que ser la de hoy, con el commit correcto. Y en la
consola, Firestore → Rules → la pestaña de historial tiene que mostrar la
publicación con la hora de hoy.

### 🔒 CIERRE — se puede dejar abierta para el paso 3, que usa la misma sesión

---

# PASO 3 · DESPLEGAR EL CODEBASE `radar`

### 🔑 SESIÓN NOMINAL DE GIOVANNY · PowerShell

Este deploy lleva **tres cosas a la vez**, y conviene saberlo: el piso de
$20.000.000 (#303, ya en `main` pero **nunca desplegado** — vive en
`functions-radar/src/index.ts`), las cuatro correcciones de este PR, y la
función nueva `avisarCierreLicitaciones` (#304).

> ⚠ **El deploy es por CODEBASE, no por función.** Desplegar `radar`
> re-despliega también `ingerirRadarSecopManana` e `ingerirRadarSecopTarde`.
> Están en el mismo bundle y su código no cambia, pero el acto las toca: hay
> que verificar **las tres** después, no solo la nueva.

### 3.0 · El censo, primero, y puede detener todo lo demás

### 🔑 LLAVE DE LECTURA — no abre ninguna sesión

```bash
node scripts/sigp/censo-ventana-radar.mjs --llave "C:/apps/APLICACION SST/_credenciales/neg-sst-app-lectura.json"
grep -i "DSAJBO-SAMC-008" _datos/censo-ventana-radar.json
```

| lo que devuelva | qué significa | qué se hace |
|---|---|---|
| aparece con `estado: detectada` | la bandeja está sana | seguir al 3.a |
| aparece con otro estado o sin bloque `radar` | defecto de criterio o de reparto | **PARAR** y avisar con esa línea del JSON |
| **no aparece** | defecto entre la fuente y la colección, y es nuestro | **PARAR.** Nada de desplegar ni de actos |

Un proceso de $564 millones que la fuente publicó, que nuestro propio criterio
admite y que no llegó a la cola, es más importante que cualquier cosa que
siguiera en este guion.

### 3.a · El pre-vuelo (solo lectura, no despliega)

```powershell
npx firebase login
node scripts/verifica-permisos-despliegue.mjs
.\scripts\deploy-funciones.ps1 -Codebase radar -Simulacro
```

El simulacro es el que ejecuta el **paso 2-bis**: lee del build qué cuenta de
runtime declara el código, prueba `iam.serviceAccounts.actAs` sobre ESA cuenta
y, si la API responde `NOT_FOUND`, se detiene antes de pedir confirmación. Si
el paso 1 se hizo bien, acá no pasa nada; si se olvidó, acá aparece.

### 3.b · El deploy

```powershell
.\scripts\deploy-funciones.ps1 -Codebase radar
```

El script pide el PR y una palabra de confirmación, verifica antes y después, y
él mismo commitea la fila de la bitácora. Si algo falla, **aborta sin
desplegar**: no hay estado a medias que limpiar.

### Verificación — las tres funciones y sus cuentas

```bash
gcloud functions describe avisarCierreLicitaciones --gen2 --region=us-central1 \
  --project=neg-sst-app --format="value(serviceConfig.serviceAccountEmail)"
# -> avisos-licitacion@neg-sst-app.iam.gserviceaccount.com

gcloud functions describe ingerirRadarSecopManana --gen2 --region=us-central1 \
  --project=neg-sst-app --format="value(serviceConfig.serviceAccountEmail)"
gcloud functions describe ingerirRadarSecopTarde --gen2 --region=us-central1 \
  --project=neg-sst-app --format="value(serviceConfig.serviceAccountEmail)"
# -> radar-secop@...  en las dos (cuentas distintas a propósito)
```

Y que el horario quedó creado, que es cosa aparte de la función:

```bash
gcloud scheduler jobs list --project=neg-sst-app --location=us-central1 \
  --format="table(name,schedule,timeZone,state)"
# el job de avisarCierreLicitaciones: '0 7 * * 1-5', America/Bogota
```

### La prueba real es la corrida de mañana

En el log de la corrida de las 06:30 tienen que aparecer:

- los **cuatro** departamentos consultados (Bogotá, Cundinamarca, Boyacá,
  Antioquia) — la corrección del territorio;
- la línea `bajo el piso de $20.000.000: N (…)` si excluyó alguno — el piso;
- la línea `fuera de familia: refrescados N · sin documento, no creados N` si
  la hubo — la corrección del refresco.

No hace falta esperarla para seguir con el paso 4.

### 🔒 CIERRE DEL PASO 3 — obligatorio antes del paso 4

```powershell
npx firebase logout
```

---

# PASO 4 · LOS ACTOS DE DATOS

### 🔑 CUENTA PROPIETARIA · Git Bash

```bash
unset GOOGLE_APPLICATION_CREDENTIALS
gcloud auth application-default login     # la cuenta PROPIETARIA, no la nominal
```

### El orden, y por qué es ese

```
   1a  →  1b  →  3b  →  1c
```

- **1a va primero** porque escribe `portafolio`, y **3b agrupa por
  portafolio**. Si 3b corre antes, no encuentra nada y lo dice.
- **1b antes de 3b** porque retirar la basura reduce lo que 3b tiene que
  mirar, y un duplicado de algo que no califica no vale fusionarlo.
- **1c va al final** porque es el que más cambia lo que Karen ve, y conviene
  que ocurra sobre una cola ya limpia.

### Cada acto se corre DOS veces

Primero sin nada (**dry-run**: lee, imprime el plan, no escribe). Se lee. Si es
lo esperado, se corre con `--apply`. El dry-run **no es una aproximación**: es
el mismo código, el mismo plan, las mismas guardas; lo único que cambia es si
escribe. Cada apply **relee los documentos uno por uno** al terminar y aborta
si no coinciden.

```bash
AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 1a-fase-portafolio
AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 1a-fase-portafolio --apply

AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 1b-ruido-lexico
AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 1b-ruido-lexico --apply

AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 3b-duplicados
AUTOR_UID=<UID-DE-GIOVANNY> node functions-radar/acto.mjs 3b-duplicados --apply
```

**Qué mirar en el plan de 1a:** `quedan con PORTAFOLIO` — es lo que 3b va a
poder agrupar. Si sale 0, **parar**: sin eso el 3b no tiene nada que hacer.

### 4.d · El recálculo del semáforo (1c) — ⏸ HOY NO SE PUEDE CORRER

```bash
# AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo
# AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo --apply
```

**Está comentado a propósito.** La instrucción 05 pide que 1c recalcule a
**v1.2**, y la v1.2 es el punto 3 de esa misma instrucción — el semáforo de la
manifestación de interés—, que quedó **pausado esperando el OK de Giovanny
sobre su diseño**. Hoy el código está en `SEMAFORO_VERSION = 'v1.1'`, así que
correr 1c recalcularía a v1.1: no es lo que la instrucción pide y gastaría el
acto.

Dos cosas tienen que pasar antes de descomentar esto:

1. Giovanny aprueba el diseño del punto 3 (está en
   `BUZON/resumenes/05_resumen.md`).
2. Se construye la v1.2 y se despliega — o sea, **otra vuelta por el paso 3**,
   porque el semáforo lo calcula código que vive en el bundle del radar.

Y cuando se corra, con los ojos abiertos: **1c cambia lo que Karen ve**. Las
menores cuantías pasan de rojo a amarillo y las que compiten por un cupo
semanal pasan de 56 a ~111. Eso no es un efecto colateral: **es** el acto.

### 🔒 CIERRE DEL PASO 4 — obligatorio

```bash
gcloud auth application-default revoke
```

---

## RESUMEN DE QUÉ CUENTA USA CADA PASO

| paso | qué hace | credencial | se cierra con |
|---|---|---|---|
| 0 | merges en GitHub | — (una persona aprueba) | — |
| 1 | crear `avisos-licitacion@` + 2 roles | **propietaria** (`gcloud auth login`) | `gcloud auth revoke --all` |
| 2 | publicar `firestore.rules` | **nominal de Giovanny** (`npx firebase login`) | se deja abierta para el 3 |
| 3.0 | censo (solo lectura) | **llave de lectura** (`--llave`) | no abre nada |
| 3 | desplegar codebase `radar` | **nominal de Giovanny** | `npx firebase logout` |
| 4 | actos 1a, 1b, 3b | **propietaria** (`gcloud auth application-default login`) | `gcloud auth application-default revoke` |
| 4.d | acto 1c a v1.2 | **propietaria** | ⏸ bloqueado: falta el OK del punto 3 |

**Las dos sesiones nunca abiertas a la vez.** Paso 1 cierra antes del 2. Paso 3
cierra antes del 4.

---

## LO QUE ESTE GUION NO HACE, Y HAY QUE DECIRLO

- **No toca los 56 documentos de menos de $20.000.000 que ya están en
  producción.** Se quedan como están (decisión de Giovanny, 4-dic-2026). El
  piso es de nacimiento: no crea documentos nuevos bajo el piso y no borra los
  que ya existen.
- **No recalcula documentos existentes a v1.2.** Ver 4.d.
- **No crea ninguna tarea programada en el equipo de Giovanny** ni deja
  sesiones abiertas.
