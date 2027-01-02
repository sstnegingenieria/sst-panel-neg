# Contrato extensión «Sabueso» ↔ panel (v1)

La extensión lee el buscador público de SECOP II y entrega lo leído. **No filtra, no quita
duplicados, no decide y no escribe en ninguna base de datos.** El panel valida y escribe.

## 0. Cómo arranca un turno

Con **cualquiera** de dos botones; la persona no busca nada a mano:

- el ícono de la extensión en la barra del navegador: abre el buscador público en una pestaña
  nueva (o usa la actual si ya está en el buscador);
- el botón «Buscar procesos nuevos» que la extensión pone dentro del buscador.

La extensión carga el buscador limpio, escribe cada palabra del turno, pone la fecha de
publicación, el estado «Publicado» y **presentación de ofertas desde hoy**, oprime «Buscar» y
recorre «Ver más». El primer turno mira 2 días atrás.

El filtro de ofertas deja por fuera lo que el listado muestra con «-»: ahí salen, como
«Publicado», contratos ya firmados. El panel repite la barrera: una fila sin plazo de ofertas
abierto va a «Excluidos», también en el envío manual. Lo que se pierde a sabiendas son las
invitaciones de entidades de régimen especial que no publican fecha.

### Captcha: esperar a la persona

Si SECOP pide un captcha (redirección a `/Public/Common/GoogleReCaptcha/` o un desafío visible;
que la página cargue el script no cuenta), se detiene y muestra «SECOP pide un captcha. Resuélvelo
y sigo solo.». La extensión **nunca lo resuelve, lo oprime ni lo evita**, y no toca ni recarga la
pestaña mientras se pide.

- Cuando la persona lo resuelve y la pestaña vuelve a cargar, espera 10 s y sigue con la palabra (o
  ficha) pendiente. Sin recargar si el formulario ya está. Hay además un botón «Ya lo resolví,
  continuar», y el ícono hace lo mismo.
- Es **el mismo turno**: no gasta otro, ni da palabras, «Ver más» o fichas de más.
- Termina sin seguir sola al **tercer captcha** del turno, a los **15 minutos** sin resolver o si se
  cierra la pestaña: entrega lo leído con `motivo: "captcha"`. Si no alcanzó a buscar y no fue por
  el tercer captcha, el turno no se descuenta y no hay lote.
- El estado vive en `chrome.storage.session`: el service worker puede dormirse mientras tanto.

### Camino manual: «Enviar lo que veo al panel»

La persona busca ella misma y oprime ese botón del buscador. La extensión solo lee las filas en
pantalla: no busca, no pulsa «Ver más», no abre fichas. El lote viaja con `manual: true`,
`palabras_usadas: []` y `cobertura: []`: no cuenta como turno ni mueve fechas. Si hay un lote sin
acusar, lo visto **se le suma** (mismo `turno_id`, con `agregadas_a_mano`) en vez de reemplazarlo.

## 1. Transporte

`window.postMessage` en la pestaña de `https://sst-panel-neg.vercel.app`, en ambos sentidos.

- El panel acepta un mensaje solo si `event.source === window`, `event.origin === location.origin`
  y `type` es uno de los de abajo.
- El panel responde con `window.postMessage(msg, location.origin)`.
- Cualquier script del mismo origen puede emitir estos mensajes: **validar la forma y tipos de
  cada campo** antes de usarlo, y escribir solo con la sesión y el rol del usuario.
- Los textos vienen de una página externa: tratarlos como texto plano, nunca como HTML.

| `type` | sentido | para qué |
|---|---|---|
| `NEG_SABUESO_PANEL_LISTO_V1` | panel → extensión | «ya estoy escuchando» |
| `NEG_SABUESO_LOTE_V1` | extensión → panel | resultado de un turno |
| `NEG_SABUESO_ACUSE_V1` | panel → extensión | «lote recibido y guardado» |
| `NEG_SABUESO_CONFIG_V1` | panel → extensión | palabras y desde cuándo cubrir (todo opcional) |
| `NEG_SABUESO_PEDIR_FICHAS_V1` | panel → extensión | pedir fichas (opcional) |
| `NEG_SABUESO_FICHAS_V1` | extensión → panel | fichas leídas |
| `NEG_SABUESO_GUARDADO_V1` | panel → extensión | cómo va el guardado (solo modo automático) |

## 2. Secuencia obligatoria

1. El panel monta su listener `message` **con sesión ya iniciada** (rol autorizado) y envía
   `{ "type": "NEG_SABUESO_PANEL_LISTO_V1" }`.
2. La extensión envía el lote pendiente, si hay uno.
3. El panel valida, escribe y responde `{ "type": "NEG_SABUESO_ACUSE_V1", "turno_id": "…" }`.

- **El mismo lote puede llegar más de una vez.** El panel debe ser idempotente por `turno_id`.
- **Sin acuse, la ventana de búsqueda no avanza**: el turno siguiente vuelve a buscar desde la
  misma fecha. Acusar solo después de haber escrito, o cuando la persona cierra un turno que no
  trajo nada para escribir. Con `ok: false` acusar después de mostrar
  el aviso (un lote con `ok: false` nunca avanza la ventana).
- En modo de revisión el lote pendiente se pierde al cerrar el navegador (no avanza la ventana,
  se vuelve a buscar). En modo automático se conserva.

### Modo automático

El panel lo declara en su aviso: `{ "type": "NEG_SABUESO_PANEL_LISTO_V1", "automatico": true }`.
`false` devuelve la extensión al modo de revisión; un aviso sin el campo (el del propio puente)
no cambia nada. La extensión recuerda el último valor. Con `true`:

- No trae el panel al frente: lo abre o le entrega por detrás. La pestaña de una ficha también
  va por detrás, y solo sale al frente si hay captcha.
- El lote sin acusar y las fichas ya leídas **sobreviven al cierre del navegador**. Si el panel
  vuelve a pedir una ficha leída, se le contesta sin abrirla otra vez.
- En la pestaña de SECOP solo se ve «Buscando…», «Listo.» o qué hacer. Sin cifras.

El panel guarda desde cualquier pantalla, sin revisión, y responde:

```jsonc
{ "type": "NEG_SABUESO_GUARDADO_V1", "turno_id": "…", "estado": "guardando" }
// "guardando" | "sin_guardar" | "rechazado"
{ "type": "NEG_SABUESO_ACUSE_V1", "turno_id": "…", "leidos": 40, "aviso": null }
```

`leidos` es el número de filas del lote que se guardó: si el pendiente ya tiene otro (se le
sumaron filas a mano), sigue pendiente. `aviso: "captcha"` dice que una ficha pidió captcha.

## 3. `NEG_SABUESO_LOTE_V1`

```jsonc
{
  "type": "NEG_SABUESO_LOTE_V1",
  "version": 1,
  "turno_id": "uuid",
  "iniciado_en_iso": "2026-01-15T08:00:00-05:00",
  "terminado_en_iso": "2026-01-15T08:03:10-05:00",
  "palabras_usadas": ["mantenimiento", "…"],   // las que se alcanzaron a lanzar
  "cobertura": [                               // hasta dónde quedó CADA palabra
    { "palabra": "mantenimiento", "desde_iso": "2026-01-10T00:00:00-05:00",
      "completa": true, "procesos": 7 }
  ],
  "sin_novedades": false,                      // respondió bien y no había nada nuevo
  "procesos": [ /* Proceso */ ],
  "avisos": [ /* Aviso */ ],
  "limites_aplicados": {
    "MAX_TURNOS_DIA": 2, "MAX_PALABRAS_TURNO": 10, "MAX_VER_MAS_POR_PALABRA": 4,
    "MAX_FICHAS_TURNO": 8, "PAUSA_ENTRE_BUSQUEDAS_MS": 4000, "PAUSA_ENTRE_FICHAS_MS": 5000,
    "ESPERA_RESULTADOS_MS": 3500, "MAX_ESPERA_RESULTADOS_MS": 15000
  },
  "ok": true,
  "motivo": null
}
```

### `cobertura` — la fecha es POR PALABRA

Las palabras rotativas no se buscan todas en cada turno. Con una sola fecha de
turno, una palabra buscada el lunes y otra vez el jueves arrancaba desde el
miércoles, y lo publicado entre el lunes y el miércoles para esa palabra no lo
veía nadie — un hueco que crecía con cada vuelta de la rotación.

Por eso el lote dice hasta dónde quedó CADA palabra. **Solo avanza la fecha de
las palabras con `completa: true`**: una palabra cortada por captcha, por un
error o porque el turno se detuvo antes de llegar a ella conserva su fecha vieja
y la próxima vez vuelve a cubrir ese tramo. Una palabra que el turno nunca
alcanzó NO aparece en la lista — ausencia es lo mismo que no avanzar.

Una palabra que llega al tope de «ver más» **sí queda completa**: los resultados
vienen del más nuevo al más viejo, y repetir la misma fecha releería las mismas
filas sin cerrar nunca el hueco. Lo que faltó viaja en el aviso `hueco`.

Una palabra `vacio` queda COMPLETA: la página respondió y dijo que no hay nada.

### El hueco y el segundo turno

Cada palabra de `cobertura` trae además `cubierta` (se vio hasta su fecha) y
`queda_hasta_iso` (si no, la publicación más vieja que se alcanzó a ver). Con el
acuse, la extensión guarda por palabra el tramo que faltó, con sus dos fechas.

El segundo turno del día, si hay huecos, va por esos tramos usando «publicación
hasta», **como mucho en 6 de sus 10 búsquedas**: las demás son de palabras del
turno normal y van primero. En `cobertura`, las del tramo llevan `hueco: true` y
no mueven la fecha de la palabra; `solo_hueco: true` solo si todas son de tramo.
Un hueco se borra únicamente cuando quedó cubierto; si no alcanzó, se recorta
hasta lo más viejo visto. Si una pasada no avanza (más de 25 filas que el filtro
no puede separar), se conserva marcado y no se insiste en él.

### Lo publicado antes de encender

El panel manda, antes de `PANEL_LISTO`, `NEG_SABUESO_CONFIG_V1` con
`cubrir_desde_iso`: el día de la publicación más reciente que el radar vio. La
extensión lo toma **una sola vez** (máximo 30 días atrás) y cada palabra busca
desde ahí la primera vez que le toca en modo automático. Lo que no quepa queda
como hueco marcado, que va por delante de los desbordes de cada día.

Los límites no cambian: cuenta como turno, con el mismo tope de palabras y de
«Ver más».

### `sin_novedades` — un turno tranquilo no es una falla

`true` cuando la página respondió bien y TODAS las palabras dijeron «no hay
resultados». Es el resultado normal de un sábado o de un turno hecho dos horas
después del anterior: el panel lo muestra en gris, no en rojo. El motivo
`turno_en_cero` ya no existe.

Lo que sí es falla es no reconocer la estructura, y eso sigue viajando en
`motivo: "estructura_cambiada"` con `ok: false`.

### `ok` / `motivo`

| `ok` | `motivo` | `procesos` | qué hace el panel |
|---|---|---|---|
| `true` | `null` | ≥ 1 | importar |
| `true` | `null` + `sin_novedades: true` | `[]` | **mensaje GRIS «sin procesos nuevos»**; no hay nada que importar |
| `false` | `"captcha"` | lo leído antes (puede ser `[]`) | avisar; importar lo leído |
| `false` | `"estructura_cambiada"` | lo leído antes | avisar; mostrar `ids_faltantes`; importar lo leído |
| `false` | `"sin_respuesta"` | lo leído antes | avisar; importar lo leído |
| `false` | `"error_pagina"` | lo leído antes | avisar; importar lo leído |

El límite diario de turnos y la espera del captcha se avisan en la página de SECOP; mientras espera no hay lote.

### Proceso (siempre las 16 claves)

```jsonc
{
  "id_secop": "CO1.NTC.0000000",   // string | null
  "referencia": "ABC-001 (Presentación de oferta)",   // string, tal cual
  "referencia_sin_fase": "ABC-001",                    // string
  "entidad": "…",                                      // string
  "descripcion": "…",   // string, CORTADA por SECOP (~200): la palabra puede no aparecer
  "fase": "Presentación de oferta",                    // string
  "publicacion_iso": "2026-01-15T15:21:00-05:00",      // string | null
  "publicacion_cruda": "15/01/2026 3:21 PM (UTC -5 horas)",
  "ofertas_desde_iso": null,                           // string | null
  "ofertas_desde_cruda": "-",                          // string
  "cuantia_cop": 18000000,   // number | null; vacío, «-», 0 u otra moneda = null
  "cuantia_cruda": "18.000.000 COP",
  "estado": "Publicado",                               // string
  "palabra_origen": "mantenimiento",                   // string
  "sin_identificador": false,   // true => id_secop y url_ficha null: mandar a «Por verificar»
  "url_ficha": "https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.0000000&isFromPublicArea=True"
}
```

**Hay duplicados a propósito**: un proceso hallado por varias palabras aparece una vez por cada
una. Deduplicar por `id_secop`.

### Aviso

Objeto con `codigo` y datos según el caso. Ignorar códigos desconocidos.

| `codigo` | campos extra | significado |
|---|---|---|
| `hueco` | `hueco: true`, `palabra`, `motivo` (`tope` \| `sin_respuesta`), `desde_iso`, `fecha_mas_antigua_iso` (string\|null) | **mostrar**: faltó ver de `desde_iso` a `fecha_mas_antigua_iso` |
| `ver_mas_sin_respuesta` | `palabra` | «Ver más» no agregó filas |
| `palabra_sin_resultados` | `palabra` | normal |
| `sin_identificador` | `cantidad` | filas sin `CO1.NTC` |
| `captcha` | — | |
| `estructura_cambiada` | `ids_faltantes` (string[]), `filas_irregulares` (number, opcional) | `ids_faltantes` vacío = cambió la tabla |
| `sin_respuesta` | `palabra` | |
| `error_pagina` | `detalle` | |

## 4. `NEG_SABUESO_CONFIG_V1`

```jsonc
{ "type": "NEG_SABUESO_CONFIG_V1", "palabras_fijas": ["…"], "palabras_rotativas": ["…"],
  "cubrir_desde_iso": "2026-01-15T00:00:00-05:00" }
```

Reemplaza la configuración guardada. Lista ausente o `palabras_fijas` vacía = valor por
defecto; `palabras_rotativas: []` = sin rotativas. Las tildes cuentan. Topes: 10 palabras por
turno, máximo 2 rotativas. **La restricción «solo gerencia» la aplica el panel**: la extensión
no conoce roles.

## 5. Fichas

El panel decide cuáles valen la pena (la extensión no decide).

```jsonc
{ "type": "NEG_SABUESO_PEDIR_FICHAS_V1", "turno_id": "…", "ids": ["CO1.NTC.0000000"] }
```

Solo ids presentes en el **último** lote; máximo 8 por turno en total; cada una una sola vez.
La extensión las abre una por una en una pestaña nueva, con pausa entre ellas, y responde una
sola vez al final (8 fichas tardan más de un minuto). A diferencia del lote, la respuesta **no
se guarda ni se reenvía**: si la pestaña del panel se cierra antes, se pierde y esas fichas no
se pueden volver a pedir en ese turno.

```jsonc
{
  "type": "NEG_SABUESO_FICHAS_V1",
  "version": 1,
  "turno_id": "…",
  "ok": true,
  "motivo": null,   // null | "captcha" | "error_pagina" | "ocupado" | "turno_desconocido"
  "no_leidas": [],  // ids pedidos y no leídos
  "fichas": [{
    "id_secop": "CO1.NTC.0000000",
    "precio_estimado_cop": null,        // number | null
    "precio_estimado_crudo": null,      // string | null
    "objeto": null,                     // string | null
    "codigos_unspsc": [],               // string[] de 8 dígitos
    "limitado_mipyme": null,            // true | false | null (null = no se pudo saber)
    "direccion_ejecucion": null,        // string | null
    "tipo_proceso": null,               // string | null
    "adjudicado": null,                 // true | false | null. El nombre NO se lee ni se envía
    "contrato_firmado": null,           // true | false | null. Solo «Fecha de Firma del Contrato»
    "cierre_iso": null,                 // string | null. «Presentación de Ofertas»
    "garantias": [],                    // { etiqueta, valor }[]
    "documentos": [],                   // nombres; no se descarga nada
    "cronograma": [],                   // { etiqueta, fecha_iso, fecha_cruda }[]
    "cronograma_ambiguo": false,
    "manifestacion_interes_iso": null,  // string | null
    "solicitud_limitacion_mipyme_iso": null
  }]
}
```

`null` o `[]` significa «no determinado», nunca «no hay». Con `cronograma_ambiguo: true` las dos
fechas de manifestación van en `null`.

> Precio, dirección, tipo de proceso, adjudicado, firma y cierre se compararon con las etiquetas
> de dos fichas reales (una contratada y una abierta). Las fechas de manifestación y la
> limitación a MiPymes **siguen sin comparar**. Con `adjudicado` o `contrato_firmado` en `true`
> el panel excluye el proceso; la dirección sola no decide la zona.
