# La sesión con la cuenta propietaria — un solo guion, en orden

*Preparado el 4-dic-2026 por la instrucción 05 del buzón. **Revisado el
8-dic-2026 por la instrucción 20**, con el alcance reducido: el PASO 2 (reglas)
**ya se ejecutó** y queda como registro, no como tarea. **Actualizado el mismo
día**, después de que Giovanny mergeara #279 y #327: el PASO 0 también quedó
completo. Todo lo demás sigue sin ejecutarse. Es la secuencia completa para
hacer de una sentada con Giovanny lo que falta.*

> ## ⏱ QUÉ FALTA, EN UNA PANTALLA
>
> | paso | qué | estado al 8-dic-2026, 23:30 |
> |---|---|---|
> | 0 | merges | ✅ **NO FALTA NINGUNO** — #279 entró el 8-dic (`431dfcb`) |
> | 1 | crear `avisos-licitacion@` | ⬜ **pendiente** — bloquea el 3 |
> | 2 | publicar reglas | ✅ **HECHO** (`8d170d7`, 8-dic 19:39 Bogotá) |
> | 3.0 | censo | ⬜ pendiente, y **puede detener todo lo demás** |
> | 3 | desplegar codebase `radar` | ⬜ **pendiente** — es lo que pone vivos los puntos 3 y 6 |
> | 4 | actos 1a/1b/3b/1c | ⬜ pendiente, **ya desbloqueado** |
>
> Ruta crítica: **1 → 3.0 → 3 → 4.** Unos 40 minutos si el censo sale sano. El
> paso 1 va primero porque el 3 se detiene solo si la cuenta no existe.
>
> **Ya no hay nada que mergear.** `main` = `2a5df45`. Todo lo que este guion
> despliega y corre está en el repositorio; lo único que falta es correrlo.

Este guion **reemplaza** a `docs/sentada-actos-radar.md` como plan del día: ese
se escribió el 14-nov para una sentada más corta (censo + deploy + cuatro
actos) y sigue siendo la referencia detallada de cada acto, pero no incluye la
cuenta de servicio de la obligación ni el turno de reglas. Lo que aquí se
resume, allá está explicado; donde los dos difieran, manda este.

> ✅ `docs/sentada-actos-radar.md` **ya está en `main`**: entró con #279 el
> 8-dic. (Este aviso decía lo contrario hasta ese merge.)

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

**Estado al 8-dic-2026: NO FALTA NINGÚN MERGE.** Verificado contra
`origin/main` (`2a5df45`), no supuesto:

| para el paso | qué hace falta | estado |
|---|---|---|
| 1 y ~~2~~ | **#304** — la cuenta `avisos-licitacion@` en el código, `avisarCierreLicitaciones`, el bloque de `avisos_licitacion` en las reglas, el paso 2-bis de `deploy-funciones.ps1` | ✅ **en `main`** (`3997de3`) |
| 3 | **#310** correcciones del radar — piso + cancelaciones + refresco + territorio + festivos | ✅ **en `main`** (`c6612a3`) |
| 3.0 | el censo `scripts/sigp/censo-ventana-radar.mjs` | ✅ **en `main`** desde #283 (3-dic) |
| 3 y 4.d | **#312** semáforo v1.2 — `SEMAFORO_VERSION = 'v1.2'`, la cola de gerencia y su regla | ✅ **en `main`** |
| 3 | **#303** piso de $20M | ✅ **en `main`**, nunca desplegado |
| 3 | **#316** «nació vencida» — la cuarta exclusión y el contador `nacieron_vencidas` | ✅ **en `main`** (8-dic) |
| 3 | **#326** (instrucción 15) — el caso inferido se marca `MANIFESTACION_SIN_CONFIRMAR` en vez de apartarse | ✅ **en `main`** (`711a5e5`, 8-dic) |
| 4 | **#279** `sentada-actos` — `functions-radar/acto.mjs` y los cuatro actos `1a/1b/1c/3b` | ✅ **en `main`** (`431dfcb`, 8-dic). Su `TS2345` se arregló con `fase: null` (instrucción 21) |
| 4 | **#327** este mismo guion, con el paso de reglas ya hecho | ✅ **en `main`** (`2a5df45`, 8-dic) |

> ✅ **El paso 0 está COMPLETO.** Hasta el merge de #279 este bloque avisaba que
> faltaba ese PR y que el paso 4 estaba bloqueado; ya no. Todo el código que
> este guion despliega y corre está en `main`, verificado en verde ahí mismo:
> `tsc` 0, `typecheck:emulator` 0, `functions-radar` 0, `build` 0, suite
> **139 / 2.830**, emulador **20 / 1.106**.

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
ls scripts/sigp/censo-ventana-radar.mjs
grep -n "avisos-licitacion@" functions-radar/src/obligacion.ts
grep -n "avisos_licitacion" firestore.rules
grep -n "cierraRevisionGerencia" firestore.rules
grep -n "SEMAFORO_VERSION" src/utils/sigp/semaforo.ts
grep -n "nacioVencida" src/utils/sigp/bandejaLicitaciones.ts
ls functions-radar/actos functions-radar/acto.mjs
ls docs/sentada-actos-radar.md
```

**Los nueve tienen que responder**, y el 8-dic respondieron todos: el censo, la
cuenta en el código, el bloque de `avisos_licitacion`, el helper
`cierraRevisionGerencia()`, la versión `v1.2`, la exclusión «nació vencida», el
runner `acto.mjs`, los cuatro actos y la referencia detallada de cada uno.

Si alguno **no** responde, no es un problema de ruta: es que se está en un
checkout viejo. `git log --oneline -1` tiene que dar `2a5df45` o algo posterior.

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

### 🔒 CIERRE DEL PASO 1 — obligatorio antes del paso 3

```bash
gcloud auth revoke --all
```

> Decía «antes del paso 2» hasta el 8-dic. Con el paso 2 ya hecho, **el
> siguiente que abre sesión es el 3**, y es nominal, no propietaria. La regla de
> fondo no cambió: las dos sesiones nunca abiertas a la vez.

---

# PASO 2 · EL TURNO DE REGLAS CON SST — ✅ **YA SE HIZO**

> **Hecho el 8-dic-2026 a las 19:39 de Bogotá** (`2026-12-09T00:39:26Z`), por
> Giovanny con su sesión nominal, con `scripts/deploy-reglas.ps1`, verificado
> **byte-idéntico**. Fila real de `docs/bitacora-deploys.md`:
>
> ```
> | 2026-12-09T00:39:26Z | 8d170d7 | #224 #304 #312 #322 | 5533382c-… | f9496c6a-… | giovanny.montes@negingenieria.com | byte-identica |
> ```
>
> **Este paso ya no se corre.** Queda como registro para que nadie lo repita y
> para que la verificación de abajo se pueda rehacer en cualquier momento.

### Qué quedó publicado, y que cubre los dos bloques que faltaban

El deploy llevó cuatro PRs, y entre ellos **los dos** que este guion esperaba:

| bloque | de dónde | para qué |
|---|---|---|
| `avisos_licitacion` | **#304** | la colección de la obligación de cierre (punto 6). Solo **concede** lectura a quien gestiona licitaciones y niega toda escritura de cliente |
| cola de revisión de gerencia — helper `cierraRevisionGerencia()` + dos condiciones en el `allow update` de `licitaciones` | **#312** (semáforo v1.2) | este **RESTRINGE**: antes cualquier rol del módulo podía escribir `revision_gerencia.revisada_por` y vaciar la cola, porque las condiciones vivían solo en el cliente |

Los otros dos (#224, #322) eran de SST y del módulo, y entraron en el mismo
turno porque `firestore.rules` **es un solo archivo compartido**: publicar las
reglas publica también lo que el otro subsistema tenga sin desplegar. Por eso
este paso siempre necesitó acordar turno, y por eso iba antes del deploy de
funciones — era el único paso que dependía de otra persona.

### Verificación, rehacible ahora mismo

Lo que prueba que **no quedó nada por publicar** no es la bitácora sino el diff:

```powershell
# vacío = las reglas vivas son exactamente las de `main`
git --no-pager diff 8d170d7..HEAD -- firestore.rules
```

**Verificado vacío el 8-dic-2026 a las 23:30 contra `main` `711a5e5`.** Es
decir: ni #316 ni #326 (instrucción 15) agregaron o cambiaron una sola regla —
los dos son código de panel y de radar, no de Firestore.

```powershell
Get-Content docs/bitacora-deploys.md -Tail 3
```

### Si en el futuro hay que volver a publicar reglas

El procedimiento no cambió, y vale la pena tenerlo acá:

> ⛔ **Las reglas se publican SOLO con `scripts/deploy-reglas.ps1`**, nunca con
> `firebase deploy` directo. El script anexa su fila a
> `docs/bitacora-deploys.md` con `AppendAllText`; un deploy a mano deja las
> reglas cambiadas y la bitácora mintiendo.

Y el diff **nunca va contra `origin/main`**: va contra el commit del último
deploy, leído de la bitácora. Contra `main` mostraría cero y daría la sensación
falsa de que no hay nada que publicar.

```powershell
Get-Content docs/bitacora-deploys.md -Tail 5   # de ahí sale el commit
git --no-pager diff <commit-del-ultimo-deploy>..HEAD -- firestore.rules
```

Si aparece cualquier `match` que no se esperaba, **parar** — ese es el momento
de verlo, no después. Y hay que confirmar con SST que su parte está como ellos
la quieren antes de apretar.

---

# PASO 3 · DESPLEGAR EL CODEBASE `radar`

### 🔑 SESIÓN NOMINAL DE GIOVANNY · PowerShell

**Este es el paso que pone vivos los puntos 3 y 6.** Hasta que no corra, todo
lo que se mergeó desde el 4-dic existe en `main` y no existe en producción.

Lleva **seis cosas a la vez**, acumuladas porque el codebase `radar` no se
despliega desde antes del piso. Conviene tener la lista a la vista, porque la
verificación de después es sobre todas:

| qué | de dónde | qué cambia en la corrida de mañana |
|---|---|---|
| piso de $20.000.000 | **#303** | deja de crear documentos bajo el piso. No borra los que ya existen |
| cuatro correcciones del radar | **#310** | cancelaciones, refresco, territorio, festivos |
| semáforo **v1.2** | **#312** | el criterio con el que nacen los documentos nuevos. Los que ya existen **no** se mueven solos: eso es el acto 1c del paso 4 |
| `avisarCierreLicitaciones` | **#304** | la función programada de la obligación de cierre. **Es nueva: hoy no existe en producción** |
| «nació vencida» | **#316** | cuarta exclusión: no crea documento si el cierre ya había pasado cuando lo detectó. Deja el conteo en `nacieron_vencidas` (~60 por corrida) |
| `MANIFESTACION_SIN_CONFIRMAR` para el caso inferido | **#326** (instrucción 15) | el proceso cuya manifestación solo se *infiere* cerrada ya no se aparta: se marca y queda trabajable |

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

### Los conteos: qué comparar, y cuál número NO está medido

El dry-run imprime el plan; la pregunta es contra qué compararlo. Lo que **sí**
está verificado en el código (`radarCorrida.ts` ~905-916):

> **Cada proceso excluido se cuenta en UN solo cubo, no en dos.** El orden es
> `nacieron_vencidas` primero, piso de $20M después, y cada rama hace
> `continue`. O sea: un proceso que nació vencido **y** está bajo el piso
> aparece solo en `nacieron_vencidas`. Por eso al entrar #316 el conteo del
> piso **baja** — no porque el piso excluya menos, sino porque el otro cubo se
> queda con parte de lo que antes contaba él.

Eso es el mecanismo. Los números concretos son otra cosa:

| número | de dónde sale | estado |
|---|---|---|
| el conteo del piso después de #316 | la corrida | ⚠ la instrucción 20 recuerda «baja a 5». **No lo pude verificar**: no está en ningún documento del repo ni en los resúmenes del buzón |
| `nacieron_vencidas` por corrida | la corrida | ⚠ la instrucción 20 recuerda «~60». **Tampoco verificado.** Lo medido el 7-dic fue otra cosa: 1.106 de 1.171 candidatos (94,4 %) sobre el **pozo público**, no sobre la colección |

**Así que el número real se lee, no se supone.** Después del primer deploy del
paso 3, la corrida lo deja escrito:

```bash
node scripts/sigp/censo-ventana-radar.mjs --llave "C:/apps/APLICACION SST/_credenciales/neg-sst-app-lectura.json"
```

Y el contador vive en `configuracion/radar_secop`, con `dia_corrida` al lado
para que el número sea reproducible. Si lo que sale se aleja mucho de lo que se
esperaba, eso **no** es razón para parar el acto: es razón para mirar el
`dia_corrida` antes de comparar dos cifras de días distintos.

### 4.d · El recálculo del semáforo (1c) — ✅ YA SE PUEDE CORRER, con una compuerta

Estuvo comentado hasta el 4-dic porque la instrucción 05 pedía recalcular a
**v1.2** y la v1.2 no existía: correrlo habría recalculado a v1.1, que no es lo
pedido, gastando el acto. **La v1.2 ya está en `main`** (#312), y el criterio
quedó a v1.2 con el merge del 8-dic (#311). La compuerta que queda no es el
código: es que el **bundle desplegado** también sea v1.2, o sea el paso 3.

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

> ✅ **`acto.mjs` ya está en `main`** (#279, `431dfcb`, 8-dic). Si el comando
> responde que no encuentra el archivo, es un checkout viejo, no un merge que
> falta: ver la verificación del paso 0.
>
> Una consecuencia del arreglo de #279 que conviene saber antes de correrlo:
> el acto alimenta el motor del semáforo con **`fase: null`** (decisión de
> Giovanny, 8-dic), para que el recálculo sea atribuible al **criterio** y no a
> datos nuevos. Eso significa que **1c no estampa el amarillo
> `MANIFESTACION_SIN_CONFIRMAR` en ningún documento existente**. Tampoco lo
> apaga. Prenderlo sobre lo que ya está sería un acto aparte, con su propio
> motivo.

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
- aparece **una** sección nueva en la bandeja del radar: **«Revisión de
  gerencia»**, con contador a la vista. Su subtítulo dice *«Posiblemente se
  podía y no se hizo»* — el *Posiblemente* es deliberado y es decisión de
  Giovanny del 8-dic-2026, porque ahí cae también el caso que solo se infiere.

> ⚠ **CORREGIDO el 8-dic-2026.** Esta lista decía que aparecían **dos**
> secciones nuevas: «Revisión de gerencia» y **«Llegaron tarde»**. La segunda
> **ya no existe**: la eliminó #326 (instrucción 15) por decisión de Giovanny
> del 7-dic. El caso que iba ahí —manifestación *inferida* como cerrada— ahora
> se marca `MANIFESTACION_SIN_CONFIRMAR` y se queda en la bandeja normal,
> trabajable. **Si Giovanny busca «Llegaron tarde» en pantalla no la va a
> encontrar, y eso es lo correcto.**
>
> Lo que sí hay, y es otra cosa, es el **contador de «No entraron a la cola»**:
> los que el radar dejó de crear por cierre vencido (#316). Es un contador, no
> una cola: no hay acción que tomar ahí.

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

## ROLLBACK — qué se puede deshacer, y qué NO

Esto faltaba en el guion y lo pide la instrucción 20. La respuesta honesta es
que **los tres pasos son distintos**, y el tercero no se deshace.

### Paso 1 — crear la cuenta: ✅ reversible por completo

```bash
# quitar el rol de proyecto
gcloud projects remove-iam-policy-binding neg-sst-app   --member="serviceAccount:avisos-licitacion@neg-sst-app.iam.gserviceaccount.com"   --role="roles/datastore.user"

# borrar la cuenta
gcloud iam service-accounts delete   avisos-licitacion@neg-sst-app.iam.gserviceaccount.com --project=neg-sst-app
```

No hay datos de por medio: la cuenta es una identidad, no un estado. Si se
borra con la función ya desplegada, la función queda sin poder arrancar — así
que el orden del rollback es al revés del de la instalación: primero el paso 3,
después el 1.

### Paso 3 — desplegar funciones: ✅ reversible, re-desplegando el commit anterior

No hay botón de «volver»: el rollback de Cloud Functions es desplegar otra vez
desde el commit que estaba vivo. **Lo que lo hace posible es la bitácora**, que
guarda el commit de cada deploy:

```powershell
Get-Content docs/bitacora-deploys.md -Tail 5   # de ahí sale el commit anterior
git checkout <commit-anterior>
.\scripts\deploy-funciones.ps1 -Codebase radar
git checkout main
```

Dos avisos:

- **`avisarCierreLicitaciones` es nueva.** Volver al commit anterior no la
  «apaga»: la deja desplegada con el código viejo, o falla porque no existía.
  Para quitarla de verdad hay que borrarla:
  `gcloud functions delete avisarCierreLicitaciones --gen2 --region=us-central1 --project=neg-sst-app`.
- **El deploy es por codebase.** Un rollback re-despliega también las dos
  corridas del radar. Eso es consistente —vuelven al mismo commit— pero hay que
  verificar las tres después, igual que al instalar.

### Paso 4 — los actos de datos: ⛔ **NO hay rollback**

Esto es lo más importante de esta sección, y conviene leerlo antes de correr el
primer `--apply`.

Los actos escriben con `lote.update()` campo por campo. **No guardan los
valores anteriores en ninguna parte, y no hay acto inverso.** Verificado en
`functions-radar/actos/_comun.ts`: lo que sí hay es `AUTOR_UID` obligatorio y
una relectura documento por documento que aborta si no coincide. Eso protege
contra una escritura **incompleta** — no contra una escritura **indeseada**.

Así que el único registro de qué había antes es **lo que imprimió el dry-run**.
Eso lo convierte en parte del procedimiento, no en un paso opcional:

```bash
# guardar el plan ANTES de aplicar — es el único rollback que va a existir
AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo > _datos/plan-1c-$(date +%Y%m%d-%H%M).txt
cat _datos/plan-1c-*.txt     # leerlo, y recién entonces decidir
AUTOR_UID=<UID> node functions-radar/acto.mjs 1c-semaforo --apply
```

> La frase «cada acto se corre DOS veces» de más arriba no es una formalidad de
> prudencia: el dry-run es el respaldo. Si se salta, no hay forma de reconstruir
> qué se cambió.

Una excepción que ayuda: **1c solo mueve el bloque del semáforo**, que está en
`CAMPOS_PROTEGIDOS`. Si hiciera falta volver atrás el criterio, el camino
existe —otro acto 1c explícito, a la versión anterior— pero es un acto nuevo
que **hay que escribir**, no una opción del que ya está.

---

## RESUMEN DE QUÉ CUENTA USA CADA PASO

| paso | qué hace | credencial | se cierra con |
|---|---|---|---|
| ~~0~~ | ~~mergear #279~~ | ✅ **hecho el 8-dic** (`431dfcb`) | — |
| 1 | crear `avisos-licitacion@` + 2 roles | **propietaria** (`gcloud auth login`) | `gcloud auth revoke --all` |
| ~~2~~ | ~~publicar `firestore.rules`~~ | ✅ **hecho el 8-dic** (`8d170d7`) | — |
| 3.0 | censo (solo lectura) | **llave de lectura** (`--llave`) | no abre nada |
| 3 | desplegar codebase `radar` | **nominal de Giovanny** (`npx firebase login`) | `npx firebase logout` |
| 4 | actos 1a, 1b, 3b | **propietaria** (`gcloud auth application-default login`) | `gcloud auth application-default revoke` |
| 4.d | acto 1c a v1.2 | **propietaria** | la compuerta es que el paso 3 ya haya desplegado el bundle v1.2 |

**Las dos sesiones nunca abiertas a la vez.** Paso 1 cierra antes del 3. Paso 3
cierra antes del 4.

> Al caer el paso 2, el paso 1 ya **no** cierra «antes del 2» sino antes del 3,
> y la sesión nominal se abre una sola vez (en el 3) en vez de dos. Es la única
> consecuencia de secuencia que tuvo el deploy de reglas del 8-dic.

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
  antes de esa regla **siguen en la cola**, y de ahí no los saca el radar.
  (Hasta el 8-dic este renglón decía que estaban en «Llegaron tarde». Esa
  sección ya no existe —#326, instrucción 15—: ahora se reparten entre «Ya no
  alcanza» y «Revisión de gerencia» según el tiempo, que es lo que
  corresponde.) Dos cosas, por separado:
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
- **No publica ninguna regla.** Ya no le toca: el turno con SST se hizo el
  8-dic y la regla de la cola de gerencia quedó viva (`8d170d7`). Y mergear
  nunca pudo publicarla: este repositorio no tiene `.github/workflows`, el
  único CI es Vercel corriendo `npm run build`, así que un merge no despliega
  reglas ni funciones. Verificado el 8-dic: el diff de `firestore.rules` entre
  el commit del deploy y `main` está **vacío**.
- **No crea ninguna tarea programada en el equipo de Giovanny** ni deja
  sesiones abiertas.
