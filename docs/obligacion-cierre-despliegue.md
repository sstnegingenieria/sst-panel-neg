# Obligación de cierre — qué hay que hacer para desplegarla

La obligación de cierre (punto 6) es **una función programada propia**:
`avisarCierreLicitaciones`, en el codebase `radar`, a las 07:00 de lunes a
viernes (Bogotá). Vive en ese codebase porque reutiliza su criterio en
TypeScript, pero **tiene su propio horario**: la obligación tiene que sonar
aunque el radar esté detenido, y ese fue el cambio explícito sobre el diseño
(`docs/diseno-obligacion-cierre.md` la colgaba de la corrida de la mañana).

> **Nada de esto se ha desplegado.** Ni la función, ni la regla. Este documento
> es la secuencia, con sus comandos exactos y sus verificaciones, para la sesión
> con Giovanny.

---

## 0. ⛔ PREREQUISITO: la cuenta de servicio no existe todavía

La función declara en su código:

```ts
serviceAccount: 'avisos-licitacion@neg-sst-app.iam.gserviceaccount.com',
```

**Esa cuenta hay que crearla antes del primer deploy.** Que el deploy FALLE si
no existe es el comportamiento correcto: es una compuerta, no un problema. Sin
la compuerta, la alternativa sería que la función cayera a la cuenta de cómputo
por defecto —que suele traer `roles/editor`, 12.497 permisos— y nadie se
enteraría.

### Quién ejecuta esto: la cuenta PROPIETARIA

Por la regla de la casa «cada acto tiene su cuenta» (cap. 10 de
`CLAUDE.md`): **crear cuentas de servicio y asignar roles de IAM es
administración de infraestructura**, y eso lo hace la **cuenta propietaria** del
proyecto — que hoy sigue siendo la compartida. No la nominal de quien despliega,
y no la llave de escritura de datos.

Es el mismo reparto que falló una vez y por eso está escrito: en el incidente
del 25-nov la cuenta nominal asumió capacidades que no tenía y el acto murió a
mitad de camino.

### Los comandos

```bash
# 1. La cuenta dedicada de la obligación (PROPIA, no la del radar)
gcloud iam service-accounts create avisos-licitacion \
  --display-name="Avisos de cierre de licitacion (CF programada del punto 6)" \
  --project=neg-sst-app

# 2. Su UNICO rol: Firestore, nada mas
gcloud projects add-iam-policy-binding neg-sst-app \
  --member="serviceAccount:avisos-licitacion@neg-sst-app.iam.gserviceaccount.com" \
  --role="roles/datastore.user"

# 3. Que quien despliega pueda "actuar como" ella
#    (si el proyecto ya migró al grupo, el member es
#     --member="group:desplegadores@negingenieria.com")
gcloud iam service-accounts add-iam-policy-binding \
  avisos-licitacion@neg-sst-app.iam.gserviceaccount.com \
  --member="user:giovanny.montes@negingenieria.com" \
  --role="roles/iam.serviceAccountUser" \
  --project=neg-sst-app
```

El `run.invoker` **no se concede a mano**: lo concede el CLI acotado al
servicio, derivándolo de la cuenta declarada en el código. Está medido contra
`firebase-tools` 15.22.4 en `docs/radar-cuenta-de-servicio.md` (sección «Paso
4»), que es la referencia completa de este modelo de cuentas — este documento
solo añade la cuenta nueva.

### La compuerta es AUTOMÁTICA, y no hay respaldo silencioso

No hay que acordarse de este paso: **el paso 2-bis de
`scripts/deploy-funciones.ps1` aborta solo.** Lee del build cuál cuenta de
runtime declara el código, prueba `iam.serviceAccounts.actAs` sobre ESA cuenta
y, si la API responde `NOT_FOUND`, se detiene **antes** de pedir el PR y la
confirmación, con los tres comandos de arriba impresos en pantalla y dicho
quién los ejecuta.

**Y no hay fallback.** La función declara `serviceAccount:
CUENTA_SERVICIO_OBLIGACION` —por la constante, no por un literal— y no hay
`??`, ni `||`, ni `process.env` alrededor: si la cuenta no está, el deploy
falla; nunca cae en silencio a la cuenta de cómputo por defecto (que suele
traer `roles/editor`, 12.497 permisos). Eso está **fijado por test**, no
prometido en un comentario: `obligacionRutas.test.ts` → «la cuenta de servicio
es PROPIA, declarada y sin respaldo silencioso».

⚠ **Límite declarado del chequeo**: dice que la cuenta EXISTE y que puedes
adjuntarla. **No** dice que tenga su rol — leer la política IAM del proyecto
pide `resourcemanager.projects.getIamPolicy`, que
`roles/cloudfunctions.developer` no trae. Una cuenta creada **sin** rol
despliega bien y la función muere en su primera corrida, con
`PERMISSION_DENIED` en cada escritura, a las 07:00 y sin nadie mirando. Por eso
el comando del rol va en el mismo mensaje que el de crear la cuenta: son tres
actos, no uno.

### Verificación (que no quede en «quedó creada»)

```bash
# Que tenga EXACTAMENTE un rol a nivel de proyecto: datastore.user
gcloud projects get-iam-policy neg-sst-app \
  --flatten="bindings[].members" \
  --filter="bindings.members:avisos-licitacion@neg-sst-app.iam.gserviceaccount.com" \
  --format="table(bindings.role)"
```

### Lo que `datastore.user` NO da, dicho sin adornos

**`roles/datastore.user` es todo-o-nada sobre la base de datos.** Esa cuenta
puede escribir en cualquier colección del proyecto, `users` incluida; IAM no
sabe acotar por colección ni por ruta, y el Admin SDK **omite las Security
Rules** por diseño. Está medido y documentado en
`docs/radar-cuenta-de-servicio.md`.

Lo que impide que esta función escriba fuera de su sitio es **nuestro código**,
y por eso tiene su guardarraíl con test:
`src/utils/sigp/obligacionRutas.ts` es el único lugar que construye rutas de
escritura de la obligación (lista blanca de tres entradas), con un validador que
LANZA ante cualquier otra, y `obligacionRutas.test.ts` lee el código fuente de
la Cloud Function para verificar que **toda** escritura pasa por el validador.
La lista del radar y la de la obligación son **disjuntas**, y un test lo fija:
el radar no puede escribir avisos y la obligación no puede escribir
licitaciones.

De `users` la función lee **solo `uid`, `rol` y `estado`**, y de esos tres solo
los dos primeros llegan a escribirse. `estado` está en la lista a propósito y se
queda en la resolución: sin él, un usuario `inactivo` seguiría recibiendo
avisos. Nada personal entra ni al aviso ni a la proyección.

Eso es **mínimo privilegio escrito como prueba**, no como comentario. En
`obligacionRutas.test.ts`, bajo «de `users` solo se leen tres campos, y el test
lo FIJA»:

- el objeto proyectado no tiene **ni una clave más** que las declaradas;
- el **código** de `proyectarUsuario` toca solo `raw.rol` y `raw.estado` —
  cualquier `raw.<otro campo>` **rompe la suite** (y el test se declara
  no-vacuo: si el regex deja de encontrar accesos, falla);
- no hay puerta de atrás: ni `raw[...]`, ni `...raw`, ni `Object.keys(raw)`;
- hay **una sola** consulta a `users` en toda la función, y cada documento pasa
  por la proyección;
- ningún nombre de campo personal (`celular`, `cedula`, `email`, `correo`,
  `telefono`, `obras_asignadas`, `documentos`, `foto`) aparece en el **código**
  de la función ni de la capa pura;
- y `estado`, que se lee, **no viaja** a lo que se escribe.

---

## 1. La secuencia de despliegue

| # | qué | con qué | por qué en este orden |
|---|---|---|---|
| 0 | crear `avisos-licitacion@` + roles | **cuenta propietaria**, comandos de arriba | sin esto el deploy aborta |
| 1 | la función | `scripts/deploy-funciones.ps1 -Codebase radar` | hasta que el bundle esté vivo, nada se escribe |
| 2 | el panel (campana) | merge → Vercel | la campana lee `notificaciones`, que **no necesita regla nueva** |
| 3 | la regla de `avisos_licitacion` | `scripts/deploy-reglas.ps1` | ver abajo: no es prerequisito de nada |

**La regla no tiene ventana que cerrar, y es importante decirlo:**
`avisos_licitacion` es una colección **nueva** y su bloque solo **concede
lectura** a quien gestiona licitaciones y **niega toda escritura de cliente**.
Hasta que se despliegue, la colección queda cubierta por el CATCH-ALL, que
deniega todo — o sea que el estado previo es *más* restrictivo, no menos. La
función escribe con Admin SDK, así que **la obligación funciona sin la regla**;
lo que la regla habilita es que el panel pueda LEER la proyección. Por eso va al
final y por eso no hay prisa.

**Antes del paso 1, el pre-vuelo** (solo lectura, no despliega):

```powershell
npx firebase login
node scripts/verifica-permisos-despliegue.mjs
.\scripts\deploy-funciones.ps1 -Codebase radar -Simulacro
```

⚠ **Desplegar el codebase `radar` re-despliega sus dos funciones de ingesta**
(`ingerirRadarSecopManana` / `ingerirRadarSecopTarde`): el deploy es por
codebase, no por función. Están en el mismo bundle y no cambian, pero el acto
las toca — hay que verificar las tres después, no solo la nueva.

### Verificación después del paso 1

```bash
# Las tres funciones del codebase, y con qué cuenta corre cada una
gcloud functions describe avisarCierreLicitaciones --gen2 --region=us-central1 \
  --project=neg-sst-app --format="value(serviceConfig.serviceAccountEmail)"
# -> avisos-licitacion@neg-sst-app.iam.gserviceaccount.com

gcloud functions describe ingerirRadarSecopManana --gen2 --region=us-central1 \
  --project=neg-sst-app --format="value(serviceConfig.serviceAccountEmail)"
# -> radar-secop@...  (sin cambios: son cuentas distintas a propósito)
```

Y que el horario quedó creado, que es cosa aparte de la función:

```bash
gcloud scheduler jobs list --project=neg-sst-app --location=us-central1 \
  --format="table(name,schedule,timeZone,state)"
# el job de avisarCierreLicitaciones: '0 7 * * 1-5', America/Bogota
```

### La primera corrida: dónde se mira

La función deja su registro en **`configuracion/obligacion_cierre`**
(`ultima_corrida`, `ultimo_resumen`, `ultima_frase`, `historial` de 30). Ese
documento **no necesita regla nueva**: lo cubre el match genérico de
`configuracion`, igual que `configuracion/radar_secop`.

La frase del resumen está hecha para leerse de un tirón:

> `obligación 2026-12-04: 5 vigilado(s) · 2 avisado(s) (T3 1 · T1 1 · T0 0) · 4 aviso(s) escrito(s) · 1 proceso(s) vigilados SIN fecha de cierre: a estos la obligación no los puede avisar · rol(es) sin usuario activo: gerencia_administrativa — se avisó a admin`

Un día no hábil **no envía y lo dice** (`dia_no_habil: true`): el `1-5` del
scheduler conoce los fines de semana, pero no los festivos colombianos.

### Lo que NO va a salir en la primera corrida, y está bien (7-dic-2026)

**T0 («cerró sin movimiento») no se dispara para los procesos que el radar
detectó ya vencidos.** T0 es un reproche — dice que hubo plazo y no se usó — y
eso no aplica a un proceso que llegó con el cierre pasado: nadie lo dejó
vencer. La condición compara `creado_en` con `cronograma.cierre` (predicado
`nacioVencidaEntreDias`, compartido con la bandeja y con el radar).

Sin esto, la primera corrida tras el despliegue le habría reclamado a gerencia
por cada proceso que el radar trajo tarde — y eso, medido el 7-dic-2026 sobre
el pozo público, es el **94,4 %** de los candidatos del día (1.106 de 1.171).
Ruido con forma de incumplimiento, en el primer correo que ve gerencia.

No se callan: la frase los cuenta aparte.

> `… · 3 nació/nacieron VENCIDO(S) — el radar los trajo con el cierre ya
> pasado: no hay plazo que reclamar`

Y lo que **sí** sale igual que antes: el proceso que estaba trabajable cuando
el radar lo trajo y se venció sin que nadie lo presentara ni lo descartara con
motivo. Destinatarios sin cambio: gerencia general, gerencia administrativa y
admin — nunca el área comercial.

---

## 2. La regla, para el turno con la sesión SST

El bloque de `avisos_licitacion` **ya está escrito** en `firestore.rules`,
inmediatamente después del bloque de `licitaciones`, y el diff es
**+35 / −0 en un solo hunk, cero borrados** — verificado, no «el archivo aparece
modificado» (la lección del incidente del PR #65: una sesión paralela
sobrescribió reglas entre el E2E y el commit, y lo atrapó la pre-verificación
del deploy).

Para verificarlo en cualquier momento:

```powershell
git diff --stat firestore.rules
git diff firestore.rules | Select-String '^-[^-]' | Measure-Object -Line
```

El bloque, en una línea: **lectura para `gestionaLicitaciones()`** (que ya
contiene a los tres roles destinatarios, así que el helper alcanza tal cual) y
**`create, update, delete: if false`** — un solo escritor y es server-side.

Probado en el emulador, sin desplegar:
`src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts` corre la matriz
completa con contextos autenticados reales (los tres destinatarios leen,
comercial lee, `sst` y `tecnico` no, el anónimo no, y **nadie** escribe).

---

## 3. Qué NO toca este bloque

- **La app Flutter**: nada. Los avisos reutilizan `notificaciones` con un `tipo`
  nuevo (`licitacion_cierre`), y el provider de producción filtra por
  `user_id == uid` y su modelo es null-safe campo por campo: un `tipo`
  desconocido deja `esAprobado`/`esRechazado` en false y no tiene camino de
  crash. Verificado leyendo `notificaciones_provider.dart` y
  `notificacion_model.dart` — solo lectura.
- **Las funciones del codebase `default`**: nada. El deploy es por codebase.
- **`licitaciones`**: la obligación la **lee** y nunca la escribe. Por eso el
  estado de la obligación vive en una proyección aparte y no como campo del
  proceso: escribir ahí movería `fecha_actualizacion` y `actualizado_por` en
  cada corrida, y el proceso parecería «movido» todos los días sin que nadie lo
  moviera — ruido justo en el campo que dice si alguien lo atendió.
- **Storage**: nada.

---

*Escrito junto con el bloque, antes de desplegar nada. La referencia completa
del modelo de cuentas de servicio y de los permisos de quien despliega es
`docs/radar-cuenta-de-servicio.md`.*
