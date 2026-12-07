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

**Estado al 5-dic-2026: los pasos 1, 2 y 3 ya tienen su código en `main`.**
Lo verificado contra `origin/main` (`0a861db`), no supuesto:

| para el paso | qué hace falta | estado |
|---|---|---|
| 1 y 2 | **#304** `radar/obligacion-cierre` — la cuenta `avisos-licitacion@` en el código, `avisarCierreLicitaciones`, el bloque de `avisos_licitacion` en las reglas y el paso 2-bis de `deploy-funciones.ps1` | ✅ **en `main`** (`3997de3`) |
| 2 y 3 | **#310** correcciones del radar — piso + cancelaciones + refresco + territorio + festivos | ✅ **en `main`** (`c6612a3`) |
| 3.0 | el censo `scripts/sigp/censo-ventana-radar.mjs` | ✅ **en `main`** desde #283 (3-dic) |
| 2 | **el PR del semáforo v1.2** — la regla de la cola de gerencia y `SEMAFORO_VERSION = 'v1.2'` | ⬜ **pendiente de merge** |
| 4.d | **el PR del semáforo v1.2**, otra vez: 1c recalcula a la versión que traiga el bundle | ⬜ **pendiente de merge** |
| 4 | **`sentada-actos`** (#279) — `functions-radar/acto.mjs` y los cuatro actos `1a/1b/1c/3b` | ⬜ **pendiente de merge** |

> **Qué pasó con #304**, porque la lección es de método y no de ese PR: su
> Vercel estuvo en `failure` tres días porque
> `src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts` importa
> `functions-radar/src/adminPruebas`, y TypeScript **sigue los imports fuera
> de `include`**, así que arrastraba `functions-radar/src/*.ts` al programa de
> `tsc` de la raíz, donde sus dependencias no están instaladas. En el worktree
> compilaba —ahí sí estaban—, y eso es lo que escondió el error. Se arregló
> excluyendo **ese único archivo** del `tsc` de la raíz y moviendo su tipado a
> `tsconfig.emulator.json` (`npm run typecheck:emulator`), de modo que la
> batería de emulador no se debilitó: sigue corriendo la Cloud Function de
> verdad, 18 pruebas en verde. **Un build verde en un worktree no es
> evidencia; el clon limpio sí.**

Verificación de que el paso 0 quedó completo:

```bash
git log --oneline -1
ls functions-radar/actos functions-radar/acto.mjs
ls scripts/sigp/censo-ventana-radar.mjs
grep -n "avisos-licitacion@" functions-radar/src/obligacion.ts
grep -n "avisos_licitacion" firestore.rules
grep -n "cierraRevisionGerencia" firestore.rules
grep -n "SEMAFORO_VERSION" src/utils/sigp/semaforo.ts
```

Tiene que listar los cuatro actos, el runner, el censo, la cuenta en el código,
el bloque de `avisos_licitacion`, el helper `cierraRevisionGerencia()` y la
versión `v1.2`. Si falta alguno, ese merge no entró y su paso no se puede
correr.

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

**El turno lleva DOS bloques nuestros, no uno** (5-dic-2026):

1. `avisos_licitacion` — la colección nueva de la obligación de cierre (#304).
   Solo **concede** lectura. El estado previo es más restrictivo.
2. **La cola de revisión de gerencia** (v1.2) — el helper
   `cierraRevisionGerencia()` y dos condiciones en el `allow update` de
   `licitaciones`. Este **RESTRINGE**: hoy cualquier rol del módulo puede
   escribir `revision_gerencia.revisada_por` y vaciar la cola, porque las dos
   condiciones viven solo en el patch builder, o sea en el cliente. La regla es
   lo que hace que dejen de ser una suposición. Probada contra el emulador:
   `src/hooks/sigp/__tests__/licitacionesFirestoreRules.test.ts`, 73 pruebas,
   10 de ellas de este bloque.

   **Leer la cola no necesita regla nueva**: `gerencia_general` y `admin` ya
   están dentro de `gestionaLicitaciones()`, que es el `read` de la colección.
   Verificado en el archivo, no supuesto — la instrucción 07 pedía preparar esa
   lectura y resultó que ya existía.

Va antes por una razón de agenda, no técnica: **el turno de reglas es el único
paso que depende de otra persona.** Si SST no está disponible ese día, mejor
saberlo con la sesión apenas abierta que después de haber desplegado.

> ⛔ **Las reglas se publican SOLO con `scripts/deploy-reglas.ps1`**, nunca con
> `firebase deploy` directo. El script anexa su fila a
> `docs/bitacora-deploys.md` con `AppendAllText`; un deploy a mano deja las
> reglas cambiadas y la bitácora mintiendo.

### 2.a · El diff, antes de pedirle el turno a nadie

**El diff NO es contra `origin/main`.** Los dos bloques ya están (o van a
estar) en `main` y siguen **sin desplegar**: las reglas vivas son las del último
deploy, y eso lo dice `docs/bitacora-deploys.md`, no git. Comparar contra `main`
mostraría cero y daría la sensación falsa de que no hay nada que publicar.

```powershell
npx firebase login
# el commit del ÚLTIMO deploy de reglas, leído de la bitácora
Get-Content docs/bitacora-deploys.md -Tail 5
```

Con ese commit en la mano, el diff real de lo que se va a publicar:

```powershell
git --no-pager diff <commit-del-ultimo-deploy>..HEAD -- firestore.rules
```

Lo que tiene que mostrar: **solo** el bloque de `avisos_licitacion` y el de la
cola de gerencia (helper `cierraRevisionGerencia()` + las dos condiciones del
`allow update` de `licitaciones`). Si aparece cualquier otra `match`, **parar** —
ese es el momento de verlo, no después.

```powershell
git --no-pager diff <commit-del-ultimo-deploy>..HEAD --stat -- firestore.rules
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

### Que el horario PUEDA invocar la función — el binding `run.invoker`

Una función v2 es un servicio de Cloud Run, y el job de Cloud Scheduler la
llama por HTTP con un token OIDC. Si la cuenta de ese token no tiene
`roles/run.invoker` sobre el servicio, **el deploy queda en verde y la corrida
falla con 403**: el síntoma es «la función existe, el job existe, y no pasa
nada». Vale verificarlo en la misma sesión, y es **solo lectura**.

```bash
# 1 · quién puede invocar el servicio
gcloud run services get-iam-policy lic-ingerirRadarSecopTarde   --region=us-central1 --project=neg-sst-app   --flatten="bindings[].members"   --filter="bindings.role:roles/run.invoker"   --format="table(bindings.role,bindings.members)"

# 2 · con qué cuenta llama el horario
gcloud scheduler jobs describe firebase-schedule-ingerirRadarSecopTarde-us-central1   --location=us-central1 --project=neg-sst-app   --format="value(httpTarget.oidcToken.serviceAccountEmail)"
```

**Resultado esperado:** la cuenta que imprime (2) tiene que aparecer entre los
miembros de (1), y los miembros de (1) tienen que ser **solo cuentas de
servicio del proyecto**. Si sale `allUsers` o `allAuthenticatedUsers`, **parar**:
el radar quedaría invocable desde internet.

Dos cosas que pueden salir distintas y no son un error:

- **El nombre del servicio.** Lo deriva Firebase del id de la función y puede
  no llevar el prefijo `lic-`. Si (1) responde `NOT_FOUND`, buscar el real y
  repetir con ese nombre:
  `gcloud run services list --project=neg-sst-app --region=us-central1 --format="value(metadata.name)"`.
- **El nombre del job.** Mismo caso; sale de
  `gcloud scheduler jobs list --project=neg-sst-app --location=us-central1`,
  que ya se corre unas líneas más arriba.

Esto **no se arregla acá**. Si el binding falta, es un acto de IAM: anotarlo y
decidirlo aparte, no improvisarlo en medio del guion.

### La prueba real es la corrida de mañana

En el log de la corrida de las 06:30 tienen que aparecer:

- los **cuatro** departamentos consultados (Bogotá, Cundinamarca, Boyacá,
  Antioquia) — la corrección del territorio;
- la línea `bajo el piso de $20.000.000: N (…)` si excluyó alguno — el piso;
- la línea `fuera de filtro: refrescados N (senal n, …) · sin documento, no
  creados N` si la hubo — la corrección del refresco. Desde la v1.2 **desglosa
  por señal**: si un día esa cifra se pareciera al total de descartes, algo
  estaría creando lo que no debe.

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

### 4.d · El recálculo del semáforo (1c) — ✅ YA SE PUEDE CORRER, con una compuerta

Estuvo comentado hasta el 4-dic porque la instrucción 05 pedía recalcular a
**v1.2** y la v1.2 no existía: correrlo habría recalculado a v1.1, que no es lo
pedido, gastando el acto. **La v1.2 ya está construida** (Giovanny aprobó el
diseño del punto 3 el 4-dic) y entra a `main` en el mismo PR que esta línea.

**ANTES de correrlo, dos cosas que hay que verificar, no suponer:**

```bash
# 1 · que el código local sea v1.2
grep -n "SEMAFORO_VERSION" src/utils/sigp/semaforo.ts
# -> export const SEMAFORO_VERSION = 'v1.2'

# 2 · que el PASO 3 ya haya desplegado ese bundle
Get-Content docs/bitacora-deploys.md -Tail 3
```

La segunda es la que importa y es fácil de saltar: **el semáforo lo calcula
código que vive en el bundle del radar**. Si 1c recalcula a v1.2 y el bundle
desplegado sigue en v1.1, la corrida de mañana vuelve a clasificar con el
criterio viejo y queda media colección en cada versión. Si el paso 3 de esta
sesión no se hizo, **1c espera**.

```bash
AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo
AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo --apply
```

Y cuando se corra, con los ojos abiertos: **1c cambia lo que Karen ve**. Las
menores cuantías pasan de rojo a amarillo y las que compiten por un cupo
semanal pasan de 56 a ~111. Eso no es un efecto colateral: **es** el acto.

Lo que agrega la v1.2 encima de eso, y conviene anticiparlo porque se ve en
pantalla el mismo día:

- las menores cuantías **fuera de Bogotá y Cundinamarca** suman el amarillo de
  MiPyme — la condición no cambió una letra en #310, pero ahora **hay**
  documentos de Boyacá y Antioquia sobre los que produce veredicto;
- las que tuvieron fase de manifestación y no tienen la fecha anotada suman
  `MANIFESTACION_SIN_CONFIRMAR` — amarillo, porque lo que falta es el **dato**,
  no el proceso;
- aparecen las dos secciones nuevas de la bandeja del radar: **«Llegaron
  tarde»** y **«Revisión de gerencia»**, las dos con contador a la vista.

> ⚠ **1c es el ÚNICO acto que mueve el bloque del semáforo.** Está en
> `CAMPOS_PROTEGIDOS`, así que ninguna corrida del radar lo recalcula sola:
> cambiar de versión es un acto explícito, nunca un efecto colateral
> (invariante 5). Es la razón por la que subir `SEMAFORO_VERSION` en el código
> **no tocó ni un documento** de los que ya están en producción.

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
- **No arregla los documentos que el radar YA creó vencidos.** Desde el
  7-dic-2026 el radar no crea documento para un proceso cuyo cierre ya había
  pasado cuando lo detectó (cuarta exclusión, mismo patrón que el piso de
  $20M), y la corrida deja el conteo en `nacieron_vencidas` dentro de
  `configuracion/radar_secop`. Pero **no crear no borra**: los que entraron
  antes de esa regla siguen en la cola, en «Llegaron tarde», y de ahí no los
  saca el radar. Dos cosas, por separado:
  - La obligación de cierre ya **no les reclama** a gerencia: T0 no se dispara
    cuando el proceso nació vencido (compara `creado_en` con
    `cronograma.cierre`). Eso entró con el código, no hace falta ningún acto.
  - Sacarlos de la cola **sí** necesita un acto de datos que todavía **no
    está escrito**: primero hay que contarlos con la **llave de lectura**
    (solo lectura, sin `--apply`) para saber de cuántos se habla, y decidir
    con el número a la vista. Medido el 7-dic-2026 sobre el pozo público (no
    sobre la colección): de 1.171 candidatos del día, **1.106 (94,4 %)**
    nacían vencidos — la proporción de la colección es otra cifra y está
    sin medir.
- **No recalcula documentos existentes a v1.2 por sí solo.** Lo hace 4.d, a
  mano y a propósito. Subir `SEMAFORO_VERSION` en el código no movió ningún
  documento, y eso es la invariante 5 funcionando, no un olvido.
- **No arregla el binding `run.invoker` si falta.** Lo verifica (paso 3) y lo
  deja anotado. Tocar IAM en medio de un guion de despliegue es cómo se rompen
  las cosas que ya funcionaban.
- **No despliega la regla de la cola de gerencia por el merge.** Entra a `main`
  con el PR de la v1.2 y se publica en el paso 2, con el turno de SST. Este
  repositorio no tiene `.github/workflows`: el único CI es Vercel corriendo
  `npm run build`, así que mergear no puede publicar reglas ni funciones.
- **No crea ninguna tarea programada en el equipo de Giovanny** ni deja
  sesiones abiertas.
