# Cambio A — asignación del responsable de una licitación

> **Este es «el documento del cambio» que menciona el punto 5 de
> `criterios-entrega-licitaciones.md`.** Ese punto dice que el Cambio A se
> verifica «según su propia definición, que vive en el documento del cambio.
> Pendiente de enlazar acá cuando esté escrito». Hasta hoy no estaba escrito:
> la única mención de «Cambio A» en todo el repositorio era el propio criterio.

**Decidido por Giovanny el 26-dic-2026. Parte A construida el 26/27-dic-2026.**

---

## 1. El problema, en una frase

Hoy nadie responde por un proceso en particular: Karen ve los 861 y los avisos
de cierre le llegan a todos los comerciales por rol, así que «de todos» acaba
siendo «de nadie».

## 2. Qué es el Cambio A, y qué NO es

**Es** darle dueño a cada proceso: que gerencia reparta el trabajo, que el
asignado se entere, y que la bandeja se pueda ver por «lo mío».

**No es** una frontera de confidencialidad. Los cinco roles del módulo siguen
pudiendo LEER la colección entera (`read: gestionaLicitaciones()`), y el filtro
de la bandeja es un alcance operativo, no un candado. Angostar el `read` por
documento rompería toda consulta de lista que no venga filtrada exactamente
igual —la de gerencia incluida—, porque Firestore evalúa la regla documento a
documento y niega la consulta completa; eso sería otro cambio, bastante más
grande (colección de proyección, como `verificaciones_sst`). La frontera dura
que SÍ existe hoy es la económica: `economia` es subcolección aparte y
`operacion_comercial` no entra.

## 3. Las dos partes

| | Alcance | Estado |
|---|---|---|
| **Parte A** | Modelo + UI + regla PREPARADA + aviso por Tareas | **Construida** (este documento) |
| **Parte B** | Acotar los avisos de cierre al asignado | **No construida** — modifica el criterio 6 |

**La Parte B no se tocó a propósito.** Los avisos de plazo los reparte la
función programada `avisarCierreLicitaciones` **por rol**, y `operacion_comercial`
está dentro de `ROLES_POR_NIVEL` en T3 y T1: cada comercial recibe los avisos de
todos los procesos vigilados. Acotarlo exige editar el codebase `radar` y
desplegarlo, y además **toca el criterio 6**, que fijó «destinatarios por rol, no
por UID» y se verifica *cambiando la persona del rol sin tocar el aviso*. Esa es
una decisión de Giovanny sobre un criterio ya aprobado, no una tarea de
implementación. Consecuencia que conviene decir en voz alta: **la Parte A cambia
la bandeja y el aviso de Tareas, NO a quién le llega el aviso de plazo.**

---

## 4. El modelo

`responsable_uid: string` **ya existía** en el tipo desde antes de todo esto, sin
usar: ninguna pantalla, filtro ni aviso lo leía. El Cambio A no crea el campo,
le da significado. Se le suman dos:

| Campo | Tipo | Para qué |
|---|---|---|
| `responsable_nombre` | `string?` | Foto del nombre, para pintar 861 filas sin leer `users` por cada una. Mismo trato que `asignada_a_nombre` en Tareas. |
| `asignacion_registro` | `{ por, por_nombre, en } \| null` | **Quién decidió la asignación, y cuándo.** |

### 4.1 Por qué el registro es imprescindible (y no cosmético)

Porque **`responsable_uid` no siempre significa lo mismo**:

| Origen | Qué tiene hoy en `responsable_uid` |
|---|---|
| Radar | `''` — vacío a propósito: nadie responde por lo que nadie miró |
| Alta manual | el uid del creador |
| **Históricos importados** | **el uid de quien CORRIÓ LA IMPORTACIÓN** |

Los históricos no tienen responsable: tienen un rastro del acto de migrar. Si la
UI pintara «responsable» a partir de ese campo, cientos de procesos afirmarían
ser de alguien que nunca los trabajó — y una asignación falsa es peor que
ninguna, porque se lee como un reparto hecho.

Por eso la pregunta que hace la UI es `tieneAsignacionFormal()` —¿hay registro de
que alguien decidió?— y no `responsable_uid !== ''`. **Y por eso entregar esto no
exige tocar producción:** el campo viejo se queda como está y el significado
nuevo lo aporta el registro.

### 4.2 Forma

`asignacion_registro` calca a `manifestacion_registro`. El documento de
licitación **no tiene array `historial`**: su trazabilidad vive en sub-objetos
`*_registro` más `actualizado_por`/`actualizado_en`. Esto entra en ese idioma y
no inventa uno nuevo.

---

## 5. Quién asigna

`gerencia_general` + `admin` (`ROLES_ASIGNA_LICITACION`, espejo de
`asignaLicitacion()` en las reglas).

**El subconjunto más angosto a propósito**, mismo razonamiento que la cola de
revisión de gerencia: repartir es un acto de quien responde por la carga del
área, no de quien la recibe. Si asignar estuviera en `gestionaLicitaciones()`, el
reparto no repartiría nada — registraría quién llegó primero.

`gerencia_administrativa` y `director_proyectos` quedan fuera aunque sean
«gerencias» en otros módulos: el frente de licitaciones lo llevan gerencia
general y `operacion_comercial`, y meter roles que no miran la cola ensancharía
la regla sin que nadie la use.

**A quién se puede asignar** es otra lista: los cinco roles que PUEDEN ABRIR el
proceso (`esAsignableALicitacion`). No sirve `listarAsignables()` de Tareas tal
cual — filtra por `ROLES_PANEL_WEB`, que incluye `sst`, `auxiliar_proyectos`,
`residente_sst`, `gestion_integral` y `cliente_final`. Asignarle un proceso a
cualquiera de ellos crearía una tarea que al abrirla rebota contra
`ProtectedRoute`. **Un asignado que no puede abrir lo asignado es una asignación
rota.**

---

## 6. La regla — PREPARADA, NO DESPLEGADA

Entra al turno de reglas de la sesión con el propietario, no con el merge
(convención de la cola de revisión de gerencia).

**El hueco que cierra:** `responsable_uid` existe desde antes y **hoy no lo
protege ninguna regla** — cualquiera de los cinco roles con `update` puede
escribírselo a sí mismo. Mientras el campo no lo leía ninguna pantalla eso no
tenía consecuencia; desde que la bandeja reparte trabajo por él, sí la tiene.

Un helper nuevo y angosto (`asignaLicitacion()`) y una cláusula más en la cadena
de `allow update` que ya existe. Se lee así: **o nada de la asignación cambia, o
quien la cambia es gerencia y firma con su propio uid.**

### 6.1 Se protegen LOS DOS campos, y eso no es redundante

La primera versión de la cláusula solo miraba `responsable_uid`. **La batería del
emulador la tumbó en tres casos**, y el motivo vale la pena dejarlo escrito: el
comercial **ya figura** en `responsable_uid` de todo proceso que creó a mano (y de
los históricos, con el uid del importador). Sobre cualquiera de ésos podía
escribir `asignacion_registro` **sin cambiar el uid** —el campo no se movía, así
que la regla lo dejaba pasar— y **fabricarse una asignación formal a su nombre**.

El registro ES la afirmación de que alguien decidió; dejarlo desprotegido era
dejar desprotegido justo el dato que este cambio viene a crear. Se compara el
mapa completo, con lo que quedan cubiertos de una vez la fecha de la decisión
(que si no, se podría correr) y el nombre.

### 6.2 Por qué no afecta al panel SST

1. El cambio es **aditivo y local**: un helper nuevo más una cláusula dentro del
   `match` de licitaciones. **Ningún bloque SST se edita.**
2. **Ningún helper compartido se toca.** De lo que usa el bloque de licitaciones,
   solo `userData`, `isAuthed` y `rolActual` los usan también los bloques SST, y
   los tres quedan byte a byte iguales.
3. El archivo cierra con `match /{document=**} { read, write: if false }`: nada
   queda permitido salvo que un `match` lo diga, así que un helper nuevo no
   puede ensanchar nada por descuido.
4. La batería existente corre entera con la cláusula dentro: **84/84**, incluida
   la regresión de que el comercial sigue pudiendo trabajar el proceso.

---

## 7. El aviso

No hay que construirlo: el badge del sidebar ya se alimenta de `tareas` con
`asignada_a == uid` y `activa == true`. Si el doc se escribe bien, la persona lo
ve sola. Hizo falta: `'licitacion'` en `ContextoTarea['tipo']` y su rama en
`rutaContexto` → `/licitaciones/{id}`.

- **Id determinístico `asig_{licitacionId}_{uid}`**, con el asignado dentro. Con
  un id por proceso, reasignar exigiría SOBRESCRIBIR el doc de la persona
  anterior, y sobrescribir un doc que existe es un `update` para las reglas —no
  un `create`—, que la regla de tareas acota a campos muy concretos: el reparto
  se rompería contra un 403 justo donde más importa. Con el uid dentro, cada par
  (proceso, persona) tiene su doc.
- **Al reasignar**, el aviso de la persona anterior se **anula** con motivo
  (transición legal para quien asignó), no se borra — cero borrado físico.
- **Prioridad media y sin fecha límite.** Alta pondría toda la cola en rojo y
  apagaría la señal de lo urgente; una fecha copiada del cronograma sería una
  segunda verdad que envejece, y una tarea «vencida» por una fecha vieja es
  ruido, no aviso. La urgencia de una licitación la fija su cierre, y de eso ya
  se ocupa el punto 6.
- **Dos escrituras sin transacción**, a propósito y con la mitigación del
  precedente: la asignación es el acto y el aviso su consecuencia. Si el aviso
  falla, el proceso queda asignado y se ve en la bandeja; volver a asignar
  reintenta sin duplicar. Al revés sería peor: un aviso de algo que no se asignó.

---

## 8. El filtro de la bandeja

**Míos / Todos / Sin asignar**, con contador, filtrado en cliente junto a los que
ya hay.

**Con qué filtro ABRE** no depende solo del rol, y esto evita un defecto real: el
día del despliegue **ningún proceso tiene asignación formal** —el reparto no ha
ocurrido—, así que abrir en «Míos» por rol le mostraría a Karen una bandeja
**vacía** con 861 procesos detrás. Una bandeja vacía no se lee como «no me
asignaron nada»; se lee como «el panel se rompió». Por eso:

- `operacion_comercial` abre en **Míos** solo si **ya tiene algo asignado**;
- gerencia abre en **Todos** siempre: reparte, necesita ver lo que no repartió;
- los históricos caen en **Sin asignar**, que es la verdad.

---

## 9. CRITERIO DE ACEPTACIÓN

> Esto es lo que el punto 5 de `criterios-entrega-licitaciones.md` pide como
> «su propia definición».

**Entro como Pedro** (`gerencia_general`), **asigno un proceso a Karen** y queda
con su nombre y su marca de asignación, con quién lo asignó y cuándo.
**Entro como Karen** y veo el badge de Tareas en **+1**, la tarea «Pedro te
asignó este proceso» que al hacer clic **abre ese proceso**, y la bandeja
mostrándolo en **Míos**. **Entro como otro comercial** y ese proceso **no está**
en sus Míos. **Y Karen no logra asignarse nada a sí misma** porque la regla se lo
niega — **probado contra el emulador, no leyendo el código.**

### 9.1 Qué hay que probar, exactamente

| # | Prueba | Estado |
|---|---|---|
| 1 | Pedro asigna → el proceso muestra responsable, quién asignó y cuándo | pendiente de la prueba con usuarios |
| 2 | Karen ve el badge en +1 y la tarea lleva a `/licitaciones/{id}` | pendiente |
| 3 | La bandeja de Karen en «Míos» lo muestra; la de otro comercial, no | pendiente |
| 4 | **Karen NO se asigna a sí misma** — 403 de la regla | ✅ **emulador, 84/84** |
| 5 | **Karen tampoco se fabrica el registro** sobre un proceso donde ya figura | ✅ **emulador** |
| 6 | **REGRESIÓN: Karen sigue avanzando estados y trabajando el proceso** | ✅ **emulador** |
| 7 | Un histórico sigue apareciendo en «Sin asignar», no con dueño falso | ✅ **unitario** |
| 8 | Reasignar anula el aviso del anterior y crea el del nuevo | pendiente |

Las 4-7 ya están cubiertas por la suite automatizada. Las pruebas **1-3 y 8
exigen dos usuarios reales** con el panel levantado, y se hacen después del
deploy siguiendo el paso a paso del **capítulo 9.3** — que es la misma lista
traducida a «qué haces en el panel y qué debe pasar».

### 9.2 El paso de desplegar las reglas — **acto de Giovanny**

> ⚠ **ESTE DEPLOY LLEVA DOS CAMBIOS, Y UNO ES DE SST.** El archivo de reglas ya
> traía un commit mergeado y nunca desplegado antes que éste: `95d57df`
> (26-dic, `observacion_contratista` en `verificaciones_sst`, de **#338**). El
> próximo deploy publica **#338 + #348** en el mismo acto. Un deploy de reglas
> reemplaza el ruleset COMPLETO: no se puede publicar uno y dejar el otro.

#### Los pasos, en orden

**0. Dónde.** Un checkout tuyo, propio y limpio, con `main` al día. **No el
checkout compartido** (el script exige `main` sin cambios sin commit y
`HEAD == origin/main`; cualquier worktree de otra sesión lo hace abortar).

```powershell
git pull --ff-only
```

**1. Tu sesión, no la compartida.** La bitácora registra a la PERSONA que
despliega — por eso el script lee `npx firebase login:list` y aborta si no hay
sesión.

```powershell
npx firebase login
```

Y si tienes la variable de llave de servicio puesta, **el script aborta a
propósito** (un deploy jamás sale de una llave de servicio). Límpiala:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = $null
```

**2. Simulacro primero — solo lectura, no despliega nada.** Hace los pasos 1 a
4 y se detiene. Acá es donde ves, con tus ojos, los commits
mergeados-sin-desplegar y el diff real contra producción:

```powershell
.\scripts\deploy-reglas.ps1 -Simulacro
```

Antes de seguir, confirma dos cosas en esa salida: que el diff contiene **el
helper `asignaLicitacion()` y la cláusula de asignación** y **el
`observacion_contratista` de SST**, y nada más.

**3. El deploy.** Mismo script sin `-Simulacro`:

```powershell
.\scripts\deploy-reglas.ps1
```

Te va a preguntar dos cosas, en este orden:

| Pregunta | Qué escribir |
|---|---|
| `PR(s) que se despliegan` | **`338, 348`** — los dos. Vacío ABORTA. |
| `Escribe DESPLEGAR para continuar` | `DESPLEGAR` (exacto, mayúsculas) |

Después el script solo: despliega, **re-baja producción y verifica que quedó
byte-idéntica**, escribe la fila en `docs/bitacora-deploys.md` y la
**commitea y empuja él mismo**. No hay nada que hacer a mano ahí.

**4. Confirmación independiente.**

```powershell
.\scripts\verificar-reglas-post-merge.ps1 -LlaveLectura <ruta-llave-lectura>
```

**5. Cierra tu sesión.**

```powershell
npx firebase logout
```

#### Si algo sale distinto

| Salida | Qué pasó | Qué hacer |
|---|---|---|
| `ABORTADO: …` (exit 1) | Una compuerta previa. **No se desplegó nada.** | Lee el motivo; casi siempre es `main` sucio o sin sesión. |
| exit **2** | El deploy salió pero la post-verificación **NO** quedó byte-idéntica. | **Para y avisa.** No vuelvas a correr sin mirar. |
| exit **3** | Desplegó y verificó bien, pero **la fila de bitácora no quedó empujada**. | Commitea y empuja esa línea — el próximo arranque aborta hasta que esté. |
| «prod va adelante» | Producción tiene algo que `main` nunca tuvo. | **No fuerces.** Es el escenario del incidente del 26-oct; hay que reunificar primero. |

#### Lo que NO se hace

- `firebase deploy --only firestore:rules` a mano. **Nunca.** El script existe
  porque un deploy de reglas reemplaza el ruleset completo y una base vieja
  **borra** lo que esté vivo (incidente del 26-oct-2026).
- Desplegar desde una rama, un worktree o el checkout compartido.
- Declarar un solo PR cuando el acto publica dos.

---

### 9.3 Checklist de aceptación — **qué haces en el panel y qué debe pasar**

Se corre **después del merge y del deploy de reglas**. Antes del deploy la
regla no está viva y el punto 4 no probaría nada.

**Necesitas dos sesiones**: Giovanny (`gerencia_general`) y una comercial
(`operacion_comercial`). Si no hay dos navegadores, una en ventana de
incógnito.

| # | Qué haces | Qué debe pasar | ✓ |
|---|---|---|---|
| **1** | Como **Giovanny**: Licitaciones → abres un proceso → sección **«Responsable»** → eliges a la comercial → **Asignar** | La sección pasa a mostrar su **nombre**, **quién asignó** y **cuándo**. Antes decía «Sin asignar». | ☐ |
| **2** | Sigues como Giovanny: vuelves a la **bandeja** | El proceso muestra el chip **👤 con su nombre**. Las pills dicen **Asignación: Todos / Míos / Sin asignar**. | ☐ |
| **3** | Entras como **la comercial** (otra sesión) | En el sidebar, **Tareas con +1**. | ☐ |
| **4** | Abres **Tareas** y haces clic en la tarea nueva | Dice que **Giovanny le asignó** ese proceso, y el clic **abre ese proceso**. | ☐ |
| **5** | Vas a **Licitaciones** como ella | La bandeja abre en **«Míos»** y el proceso está ahí. | ☐ |
| **6** | Clic en **«Sin asignar»** | Ese proceso **ya no sale**; sí salen los históricos del radar. | ☐ |
| **7** | **EL QUE IMPORTA.** Como la comercial, abres otro proceso **sin asignar** | **NO existe el botón de asignar** — la sección «Responsable» no le ofrece el selector. | ☐ |
| **8** | Como la comercial, en «su» proceso: **cambia un estado** (por ejemplo, avanzar a evaluación) | **Funciona normal.** Ella sigue trabajando el proceso: lo único que no puede es repartirlo. | ☐ |
| **9** | Como Giovanny: en ese mismo proceso, **asígnaselo a otra persona** | El responsable cambia, con **registro nuevo**; a la comercial anterior el aviso **se le anula** (no le queda una tarea de algo que ya no es suyo) y al nuevo le llega el suyo. | ☐ |
| **10** | **SST**: que alguien con rol `sst` o `residente_sst` abra el panel | **Nada cambió para él.** Y comprueba de paso que su `observacion_contratista` (de #338, que viaja en el mismo deploy) funciona. | ☐ |

**El 7 es el corazón.** Si la comercial logra asignarse algo, el reparto no
reparte: registra quién llegó primero. En el emulador ya está probado que la
**regla** se lo niega aunque alguien se salte la UI (84/84); el punto 7 es la
mitad visible de esa misma garantía.

**El 8 es el contrapeso.** La cláusula mal escrita habría dejado al módulo sin
su operador. También está cubierto por el emulador.

**El 10 no es decorativo**: es la única razón por la que este checklist mira
una superficie que no es la suya. El deploy toca reglas compartidas.

---

## 10. Lo que queda abierto

1. **Parte B** — acotar los avisos de cierre al asignado. Modifica el criterio 6.
2. **QUITAR el responsable** no está implementado a propósito: tiene una pregunta
   sin responder —¿el registro se borra, dejando el proceso como si nunca se
   hubiera repartido, o se conserva diciendo quién lo soltó?— y contestarla a la
   ligera destruye justo la traza que esto viene a construir. Reasignar a otra
   persona cubre el caso real.
3. **Un proceso, un responsable.** El campo es `string`. Si hace falta más de uno,
   es otro modelo.
4. **`LicitacionNueva` sigue auto-asignando al creador** en `responsable_uid` (sin
   registro, así que la UI lo muestra como «Sin asignar»). ¿Debería nacer
   formalmente asignado a quien lo registra?
5. **Los 372 históricos** conservan el uid del importador. Con la lectura por
   registro no estorban; limpiarlos es un acto de datos opcional, posterior.
6. **Comentario desactualizado en `radarCorrida.ts`**: su doc-comment afirma que
   `responsable_uid` es campo protegido, pero **el array `CAMPOS_PROTEGIDOS` no lo
   contiene**. En la práctica el refresco no lo pisa igual (solo recorre
   `CAMPOS_REFRESCABLES` y `CAMPOS_PROTEGIDOS`, y no está en ninguna), así que
   **no hay defecto de comportamiento** — pero la garantía no está fijada por la
   lista ni por un test. No se tocó: agregarlo al array cambia un archivo que
   viaja en el bundle del radar, y eso merece su propia decisión.

---

*Escrito por Code como parte de la Parte A. La Parte B no se construyó.*
