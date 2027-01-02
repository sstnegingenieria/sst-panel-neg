# Ingesta por correo de las alertas de SECOP II — diseño

*Diseñado el 7 de diciembre de 2026, sobre la decisión de Giovanny del 6 de
diciembre. **Esto no es una implementación, no se construye y no se despliega
hasta que exista la credencial del buzón y haya un OK aparte.** No hay un solo
archivo en `src/` ni en `functions*/` detrás de este documento: es el diseño
para que ese OK se pueda dar —o negar— con algo en la mano.*

*Las formas de datos que aparecen abajo son **ilustrativas**. Ningún tipo,
constante ni función nombrada acá existe todavía; donde se nombra una pieza que
sí existe, va con su archivo.*

---

## 0 · En una página

Las alertas oficiales de SECOP II por «áreas de interés» ya llegan por correo,
pero a un buzón que nadie revisa y mal configuradas. Se creó el buzón dedicado
`secop@negingenieria.com`. El panel va a leerlo y a crear o enriquecer
licitaciones a partir de los correos de oportunidad.

| | |
|---|---|
| **qué es** | una segunda fuente de detección, el mismo día que el dato abierto, que lee un buzón propio por IMAP en modo solo lectura |
| **qué reemplaza** | al raspador como vía de «que no se escape nada» (§1) |
| **qué NO hace nunca** | leer la sesión autenticada de SECOP, seguir un enlace del correo, evadir una verificación, enviar o borrar correo |
| **regla de precedencia** | persona > dato abierto > correo, **por campo**; el correo solo llena huecos y un conflicto real no lo gana nadie en silencio (§7) |
| **identidad** | el aviso (`noticeUID`) cruzado contra el dato abierto para llegar al portafolio; nunca la referencia sola, nunca `id_del_proceso` (§5) |
| **procedencia** | un registro `{ por, en, fuente }` al lado de cada valor, con `fuente: 'correo_secop'` — el patrón de `manifestacion_registro` (§6) |
| **lo que está sin verificar** | el formato del correo, entero. Nadie de este frente ha leído uno (§2, §4) |
| **lo que no decide** | la credencial, el OK, y ese formato (§11) |

**La advertencia que va primero.** Los §4 y §5 están escritos sin haber visto un
correo. Dicen qué se espera encontrar y —sobre todo— qué hay que mirar en el
primero real antes de escribir una línea. Si ese correo no trae el enlace al
aviso, el §5 no se sostiene como está y hay que volver acá antes de construir.

---

## 1 · Qué es, y qué reemplaza

### El correo reemplaza al raspador como vía de detección

El raspador se diseñó dos veces —`docs/diseno-raspador-portal.md` (14-nov) y
`docs/diseno-raspador-enriquecimiento.md` (2-dic)— y en las dos quedó detrás de
la misma compuerta, que no es técnica: **el concepto escrito del abogado de NEG
sobre la interpretación conjunta de los capítulos VIII, XI y XIV** de los
términos de SECOP II (`docs/terminos-secop-acceso-automatizado.md`;
`diseno-raspador-enriquecimiento.md` §10). Esa compuerta sigue cerrada y este
documento no la toca.

Lo que cambia es que **la detección deja de depender de ella**. El anexo
«Suscribir» de `diseno-raspador-portal.md` ya lo había visto el 14-nov: las
notificaciones de «oportunidades de negocio» por áreas de interés son *«un canal
de DETECCIÓN por correo, oficial, sin programa de por medio»*. Ese anexo no se
diseñó porque faltaban dos cosas; una de las dos se resolvió el 6-dic:

| lo que faltaba el 14-nov | estado hoy |
|---|---|
| a qué buzón llegan las alertas y quién lo lee | **resuelto**: buzón dedicado `secop@negingenieria.com`, leído por el panel |
| qué eventos notifica SECOP a los suscritos | **sigue sin respuesta** — la consulta de `docs/consulta-colombia-compra-acceso.md` está redactada y sin enviar (pregunta 9) |

### Lo que este componente no hace, y no es una preferencia

- **No lee la sesión autenticada de SECOP II.** No tiene la credencial de la
  cuenta Proveedor, no la necesita y no hay dónde ponerla.
- **No abre el portal.** Ni la lista, ni el detalle, ni el enlace que trae el
  correo. Seguir ese enlace con un programa *es* el raspador, con su compuerta.
  El correo se lee como texto; el enlace se usa para extraer un identificador
  (§5) y nunca se visita.
- **No evade ninguna verificación anti-bot.** No hay ninguna en su camino: lee
  un buzón propio de NEG, por el protocolo que el proveedor de correo publica
  para eso.
- **No actúa en SECOP.** No manifiesta interés, no se suscribe, no configura
  áreas de interés. Configurarlas es un acto de una persona con la cuenta de NEG.

### Lo que este documento NO afirma sobre los términos

El anexo citado dice que recibir un correo que el sistema envía a un proveedor
*«no es transformar información con finalidad comercial»* y que por eso no
comparte el bloqueo del capítulo XI. **Esa lectura es de este mismo frente, no
de un abogado**, y queda marcada así. La decisión de avanzar por esta vía es de
Giovanny (6-dic); si el concepto del abogado, cuando llegue, dice algo sobre el
uso de las notificaciones, manda el concepto y no este párrafo.

### El raspador, entonces

Sigue donde estaba: diseñado, sin construir, detrás de la compuerta legal. Lo
que el raspador compraba y el correo **no** compra con certeza —el calendario
completo, la hora, la fecha de manifestación— está en el §4 como «sin
verificar». Si el correo no lo trae, esa parte del valor del raspador sigue sin
dueño; no se da por cubierta.

---

## 2 · Lo que se sabe y lo que no

| | estado | de dónde sale |
|---|---|---|
| el buzón existe: `secop@negingenieria.com`, cPanel, Latinoamérica Hosting | **dado** por Giovanny, 6-dic | la instrucción |
| IMAP en `mail.negingenieria.com:993`, SSL/TLS, con autenticación | **dado**, sin probar desde este frente | la instrucción. No hay credencial y no se pidió |
| SMTP en `:465` existe y **no se usa** | **decisión** | la instrucción |
| las filas de un mismo proceso no comparten `id_del_proceso` (0 de 11.463) y sí `id_del_portafolio` (10.421 = 90,9 %) | **medido** | `src/types/sigp/licitacion.ts`, campo `portafolio` de `ProcedenciaRadar` |
| el dato abierto publica la dirección del aviso (`noticeUID=CO1.NTC.*`) en `urlproceso.url`: 0 nulos, 98,28 % de 203.662 filas | **medido** | `docs/llave-identidad-licitaciones.md` §0 |
| `REQ ↔ NTC` es biyección donde existe; `CO1.NTC.*` identifica el aviso de **una fase**, no la licitación | **medido** | `docs/identidad-radar-raspador.md` §1.1 |
| `referencia_del_proceso` no es identidad (`SAMC-001-2025` la usan 42 entidades) | **medido** | `src/utils/sigp/secopMapeo.ts`, trampa 10 |
| qué campos trae el correo de oportunidad, en qué formato y con qué remitente | **sin verificar** — no hay un correo de muestra y este frente no tiene acceso al buzón | §4 |
| si el correo trae un enlace con `noticeUID` | **sin verificar** — misma razón. Es el supuesto del que cuelga el §5 | §4.2 |
| si el correo llega antes, igual o después que el dato abierto | **sin verificar** — no hay correos. El retraso de 2 días del dato abierto es además un supuesto parejo cuya variación no se midió (`docs/ventana-util-radar.md` §3) | §8 lo mide |
| cuántos correos llegan por día y cuántas oportunidades trae cada uno | **sin verificar** — depende de las áreas de interés, que hoy están mal configuradas | §8 lo mide |
| si la cuenta de cPanel admite una credencial de solo lectura, o restringir el envío | **sin verificar** — no se consultó al proveedor ni se abrió el panel de hosting | §3.2 |
| si una Cloud Function de `us-central1` alcanza el puerto 993 de ese servidor | **sin verificar** — no se probó; un cortafuegos del hosting podría rechazar direcciones de Google | §10, paso C3 |

---

## 3 · Punto 1 · Lectura del buzón

### 3.1 · El principio, que ya está aplicado dos veces en este repo

`functions-radar/src/index.ts` corre con `radar-secop@`, y
`functions-radar/src/obligacion.ts` con `avisos-licitacion@`, *«separada de
`radar-secop@` por decisión de Giovanny: si una de las dos funciones se
compromete, la otra no hereda su alcance»*. Y las dos dicen, con las mismas
palabras, lo que el permiso **no** hace: `datastore.user` es todo-o-nada sobre
la base, así que el límite de rutas vive en el código —`radarRutas.ts`,
`obligacionRutas.ts`— con un test que **lee el código fuente** de la función
para probar que no hay una tercera puerta. `radarRutas.ts` lo resume: *«un
límite que vive solo en el código es una intención, no un control — salvo que
tenga un test»*.

El componente de correo se diseña con esa misma exigencia, y con la misma
honestidad sobre qué capa es un control y cuál es una intención.

### 3.2 · La credencial: qué se pide, y qué es probable que no exista

Se pide una **credencial de solo lectura, propia del componente**. El buzón ya
es propio —no es la cuenta de una persona—, y esa mitad está cumplida.

La otra mitad hay que decirla sin adornos: **en una cuenta de correo de cPanel,
lo habitual es que haya una sola contraseña y que sirva para IMAP, POP y SMTP a
la vez.** Si es así en este hosting —**sin verificar**, no se consultó—, la
credencial que Giovanny entregue **no es de solo lectura**: quien la tenga puede
enviar como `secop@` y puede borrar. La propiedad «incapaz de enviar o borrar»
no se puede entonces apoyar en la credencial, y hay que construirla en capas:

| capa | qué impide | qué clase de límite es |
|---|---|---|
| **A · el servidor de correo** | enviar | **control**, si existe: que la CUENTA tenga el envío saliente suspendido en cPanel. Con eso, ni la contraseña filtrada sirve para enviar. **Sin verificar** que este hosting lo ofrezca (pregunta 3) |
| **B · el protocolo** | borrar y marcar, dentro de la sesión | **control**: el buzón se abre con `EXAMINE`, no con `SELECT`. Un buzón abierto así es de solo lectura para esa sesión y el servidor rechaza los cambios de estado (§3.3) |
| **C · el código** | abrir el buzón de otra forma; hablar otro protocolo | **intención con test**: una sola puerta por donde sale cada comando, con lista blanca de verbos, y un test que lee el fuente (§3.4) |
| **D · el entorno** | que la credencial viaje | la contraseña vive solo en el entorno del componente; nunca en el repo, en Firestore, en un log ni en este documento (§3.5) |

Lo que **ninguna** capa da si A no existe: una contraseña que, robada, no sirva
para enviar. Eso se le dice a Giovanny como pregunta abierta y no se disimula.

### 3.3 · Los comandos IMAP: cuáles se usan y cuáles no existen

La sesión completa del componente, y no hay otra:

| comando | para qué |
|---|---|
| `CAPABILITY` | saber qué anuncia el servidor; se registra en la primera corrida |
| `LOGIN` (sobre TLS desde el primer byte, puerto 993) | autenticarse. Sin TLS válido la corrida **aborta**; no hay reintento sin cifrar |
| `EXAMINE INBOX` | abrir el buzón **en solo lectura** |
| `UID SEARCH` | qué mensajes hay por encima de la marca |
| `UID FETCH … (INTERNALDATE RFC822.SIZE BODY.PEEK[])` | traer cada mensaje |
| `LOGOUT` | cerrar |

Los que **no se usan nunca**, y por qué cada uno:

| comando | qué haría |
|---|---|
| `SELECT` | abriría el buzón en lectura-escritura. Es la única diferencia entre poder y no poder cambiar el buzón dentro de la sesión, y por eso es el primer verbo prohibido |
| `STORE`, `UID STORE` | cambian marcas: `\Seen`, `\Deleted`, `\Flagged` |
| `EXPUNGE`, `UID EXPUNGE`, `CLOSE` | borran definitivamente lo marcado `\Deleted` |
| `COPY`, `MOVE`, `APPEND` | escriben mensajes en una carpeta |
| `CREATE`, `DELETE`, `RENAME`, `SUBSCRIBE` | cambian las carpetas |

**`\Seen`: no se toca, por dos vías.** `EXAMINE` impide que la lectura marque el
mensaje como visto, y además el cuerpo se pide con `BODY.PEEK[]`, que no lo
marca ni siquiera en un buzón abierto en lectura-escritura. Van las dos a
propósito: si alguien cambiara una, la otra sigue. La consecuencia práctica es
buena y es parte del diseño: **el buzón queda exactamente como si el componente
no existiera.** Una persona que lo abra en el webmail ve como no leído lo que no
ha leído ella.

**`\Deleted`: no se pone nunca.** No hay limpieza, no hay archivo, no hay «mover
a procesados». El buzón es el archivo, y quién lo vacía es una pregunta para una
persona (pregunta 4).

**Entonces el estado no puede vivir en el buzón.** Como no se marca nada, «hasta
dónde leí» se guarda del lado de NEG: `UIDVALIDITY` y el último `UID` procesado,
en `configuracion/correo_secop` (§9). Si el servidor cambia `UIDVALIDITY`, los
UID anteriores dejan de valer y el buzón se relee entero — lo que es inocuo
porque cada mensaje es idempotente por su `Message-ID` (§5.2).

*Lo que `EXAMINE` y `BODY.PEEK` garantizan es lo que dice el estándar IMAP4rev1
(RFC 3501). **El comportamiento de ESTE servidor está sin verificar**, y se
verifica con evidencia independiente del componente: tras la primera corrida en
modo censo (§10, C3), una persona abre el webmail y confirma que los mensajes
siguen sin leer y que no falta ninguno.*

### 3.4 · «Incapaz», del lado del código

Calcado de `radarRutas.ts`:

- **Una sola puerta.** Todo comando sale por una función que recibe el verbo y
  lo valida contra la lista blanca de arriba. Cualquier otro **lanza antes de
  tocar el socket**, y el mensaje nombra el verbo. Lanzar y no devolver `false`,
  por la misma razón que `validarRutaEscritura`: una corrida que falla con ruido
  se ve; un `STORE` silencioso se descubre meses después.
- **Un test que lee el fuente** del componente y exige que no exista un segundo
  lugar que escriba en el socket, que los literales `SELECT`, `STORE`,
  `EXPUNGE`, `APPEND`, `COPY`, `MOVE` no aparezcan fuera de la lista de
  prohibidos, y que no haya ninguna referencia a SMTP ni a los puertos 25, 465 o
  587.
- **Sin cliente SMTP.** No se importa ninguno y no hay código que lo hable. Es
  la capa más débil de las tres —es ausencia, no imposibilidad— y por eso la
  capa A importa.
- **Si se usa una librería IMAP** (§9.5), la librería sabe hacer todo lo
  prohibido. La puerta única envuelve a la librería y es lo único que el resto
  del componente puede importar; el test verifica eso también.

### 3.5 · La credencial en el entorno

- **No está en este documento, no está en el repositorio y este frente no la
  tiene.** El diseño se escribió sin ella.
- Vive en el entorno del componente. Hay dos caminos y la elección es de
  Giovanny (pregunta 2): el archivo `.env` del codebase, gitignoreado, que es el
  precedente de `SECOP_APP_TOKEN` en `functions-radar/src/index.ts`; o Secret
  Manager. Una contraseña que —si la capa A no existe— permite enviar como NEG
  pesa más que un token de lectura de datos abiertos, y eso inclina hacia Secret
  Manager, que a cambio exige un permiso más en IAM sobre un único secreto.
  *Sin verificar: si el mecanismo de secretos de `firebase-functions` reproduce
  el cuelgue del emulador que ese mismo archivo midió con `defineString`.*
- **Nunca se registra.** Ni en logs, ni en el registro de la corrida, ni en un
  mensaje de error. El arranque aborta si la variable falta, y el error dice
  «falta la credencial», no su valor.
- **Cuenta de servicio propia** para la función: `correo-secop@`, con
  `roles/datastore.user` y nada más (más la lectura de un secreto, si se elige
  Secret Manager). Ni `radar-secop@` ni `avisos-licitacion@`: si este componente
  se compromete —y es el único de los tres que procesa contenido escrito por
  terceros—, los otros dos no heredan nada.

### 3.6 · El correo es contenido de terceros

A un buzón le puede escribir cualquiera. Un correo que imite una alerta de SECOP
podría crear una licitación falsa con un enlace cualquiera detrás del botón con
el que Karen abre el pliego. Cuatro reglas, las cuatro de construcción:

1. **El remitente se autentica, no se lee.** El campo `From` lo escribe quien
   envía. Lo que vale es el resultado de SPF/DKIM/DMARC que estampa el servidor
   receptor (`Authentication-Results`). *Sin verificar: que este hosting lo
   estampe, y desde qué dominio envía SECOP.* Lo que no pase no crea ni
   enriquece nada: se cuenta en `rechazados_por_autenticidad`.
2. **El enlace del correo no se guarda.** Se extrae el `noticeUID`, se valida
   contra su forma (`CO1.NTC.` y dígitos) y `url_proceso` se **reconstruye** con
   el dominio oficial fijo en el código. Una URL que no venga del dominio
   esperado no produce identificador.
3. **El correo es dato, nunca instrucción**, y su HTML no se muestra en el
   panel: se extrae texto y se descarta el resto. No se descargan imágenes ni
   adjuntos.
4. **No se guardan cuerpos en Firestore.** Del mensaje se conserva su
   `Message-ID`, su fecha, su tipo y los valores extraídos. El original está en
   el buzón, que nadie borra.

---

## 4 · Punto 2 · Parseo del correo de oportunidad

### 4.1 · El formato está SIN VERIFICAR

**Este frente no ha leído un solo correo de oportunidad de SECOP II.** No hay
muestra en el repositorio, el buzón viejo no lo revisa nadie, y al nuevo no se
tiene acceso. Todo lo de esta sección es lo que se *espera*, con su grado de
confianza, y el §4.2 es la lista de lo que hay que mirar antes de construir.

Un parser escrito contra un formato supuesto falla de la peor manera: no lanza,
devuelve vacío. Por eso el primer paso de construcción (§10, C0) no es código:
es conseguir correos reales y contestar el §4.2.

### 4.2 · Lo que hay que mirar en el primer correo real

Sobre el **original completo** (el fuente con cabeceras, no un reenvío ni una
captura de pantalla):

1. **Remitente y autenticación.** Dirección y dominio del `From`; si existe
   `Authentication-Results` y qué dice de SPF, DKIM y DMARC.
2. **Asunto.** Si distingue una oportunidad nueva de una adenda, un mensaje o
   una confirmación — es lo que permitiría clasificar el tipo sin abrir el cuerpo.
3. **Estructura.** ¿`text/plain`, `text/html` o las dos? ¿Codificación y juego
   de caracteres declarados? (Las tildes de «Selección Abreviada» son la primera
   víctima de un juego de caracteres mal leído.)
4. **¿Una oportunidad por correo, o un resumen con varias?** Cambia la unidad de
   todo: del parser, del conteo y de la medición del §8.
5. **El enlace.** ¿Trae la dirección del detalle? ¿Con `noticeUID=CO1.NTC.*`?
   ¿O pasa por un redirector, o lleva a la pantalla de ingreso? **Es la pregunta
   de la que depende el §5.**
6. **Qué identificadores trae en texto**: referencia del proceso, `CO1.NTC.*`,
   `CO1.REQ.*`, `CO1.BDOS.*`, portafolio.
7. **La entidad**: ¿solo nombre, o también NIT? ¿Con qué puntuación? ¿Trae
   departamento y municipio?
8. **La modalidad**: el literal exacto, para compararlo con el vocabulario de
   `mapearModalidadSecop` (incluida la variante sin tildes de la trampa 11).
9. **Las fechas**: cuáles vienen (publicación, cierre, **manifestación de
   interés**), en qué formato y si traen hora y zona.
10. **El valor**: si viene el presupuesto y con qué separadores.
11. **El código UNSPSC**: las áreas de interés se definen por código, así que es
    plausible que venga — y sería el campo que el dato abierto trae tarde
    (trampa 5).
12. **La fase**: si el correo de una menor cuantía dice si es la fase de
    manifestación o la de oferta, y **si llega un correo por cada fase** o solo
    por la primera.
13. **Qué más llega al buzón**: adendas, mensajes de la entidad, avisos de
    cuenta, publicidad. Se necesita al menos uno de cada tipo para que «no es
    una oportunidad» sea una clasificación y no un descarte por defecto.

**Con un correo no alcanza.** Hace falta, como mínimo, uno por modalidad de las
que NEG sigue, uno de menor cuantía en cada fase si existen, y uno que no sea de
oportunidad. Si el formato varía entre ellos, eso se sabe antes y no después.

### 4.3 · El mapeo esperado a `Licitacion`, con su confianza

La interfaz es `Licitacion` en `src/types/sigp/licitacion.ts`. «Confianza» es
qué tan seguro se podrá **extraer** el valor, no qué tan cierto es en el origen.
Toda la columna depende del §4.2; ninguna celda es un hecho.

| dato del correo | campo de `Licitacion` | confianza esperada | por qué |
|---|---|---|---|
| enlace al aviso | `url_proceso` (reconstruida) y la identidad (§5) | **alta si viene con `noticeUID`**; nula si no | es un identificador con forma fija, no texto libre |
| referencia del proceso | `numero_proceso` | **media** | texto con forma libre; puede venir con los sufijos de fase que `separarFasesDeReferencia` limpia. **No es identidad** (trampa 10) |
| nombre de la entidad | `entidad.nombre` | **media** | texto libre; la puntuación puede diferir de la del dato abierto |
| NIT, orden, departamento, ciudad | `entidad.nit` · `.orden` · `.departamento` · `.ciudad` | **baja** | no se sabe si vienen. Si faltan nacen en `''`, que es el centinela de la colección, y los llena el dato abierto |
| objeto | `objeto` | **media** | puede venir truncado. Si viene truncado y el dato abierto lo trae completo, es el caso «truncamiento» del §7.4 |
| modalidad | `modalidad` | **media-baja** | depende de que el literal coincida con el vocabulario ya medido. Un literal desconocido va a `'otra'` y **se cuenta**, como `modalidad_imprevista` en el radar |
| presupuesto | `presupuesto_oficial` | **media** | formato de moneda. Cero, negativo o absurdo → `0`, con las mismas guardas de la trampa 8 |
| fecha de publicación | `cronograma.publicacion` | **media** | formato y zona sin verificar. Sin zona se lee como hora civil de Colombia (trampa 7) |
| fecha de cierre | `cronograma.cierre` | **media** | ídem. Es el campo donde un error cuesta más |
| **fecha límite de manifestación** | **no se escribe** en `cronograma.manifestacion` (§6.4) | **desconocida** | es el dato que el dato abierto no tiene (85,8 % de 10.421 procesos). Si el correo lo trae es lo más valioso del canal — y es sub-campo de persona |
| código UNSPSC | `categoria_unspsc` | **desconocida** | no se sabe si viene |
| fase | — (se guarda en el bloque `correo`) | **desconocida** | no se sabe si viene |

**Lo que el correo NO trae y nadie debe esperar de él** (por construcción, no
por observación): `id_secop`, que es `id_del_proceso` del dato abierto;
`radar.portafolio`; `estado_fuente`; `lotes`; `ofertas_recibidas`; ganador y
valor adjudicado. Un documento nacido por correo los tiene vacíos hasta que el
dato abierto lo alcance (§7.5).

### 4.4 · Reglas del parser, que no dependen del formato

- **Función pura**, sin red y sin Firestore: recibe el mensaje y devuelve
  registros más un reporte. Es el reparto de `secopMapeo.ts`, y por la misma
  razón: lo que decide se prueba con tests y con correos guardados, no con un
  despliegue.
- **Ningún nombre de campo del correo suelto en el código**: todos pasan por una
  tabla, igual que `CAMPO_SECOP`.
- **Un valor que no se pudo extraer es `null` y se cuenta.** Nunca una cadena
  vacía con apariencia de dato, nunca un `0` que diga «no hay» cuando lo cierto
  es «no lo leí».
- **Huella de estructura.** El parser calcula una firma de la forma del correo
  (qué etiquetas reconoció, cuántas). Si cambia de un día para otro, la corrida
  lo declara. Es la defensa de `diseno-raspador-portal.md` §6 aplicada al
  correo: el día que SECOP cambie la plantilla, que se note ese día.
- **Mínimo para nacer**: identificador del aviso, entidad y objeto. Sin los
  tres, el correo no crea nada y queda contado con su motivo.
- **Lo que no es oportunidad no se procesa en esta versión**: se clasifica y se
  cuenta por tipo. Qué hacer con las adendas es otro bloque.

---

## 5 · Punto 3 · Identidad y deduplicación

### 5.1 · Los hechos medidos contra los que se diseña

1. **`id_del_proceso` no une nada.** Las filas de un mismo proceso no lo
   comparten: cruzan 0 de 11.463. Es el identificador de una **fase**.
2. **`id_del_portafolio` sí**: cruzan 10.421, el 90,9 %. Es lo único que une las
   fases, y el 9,1 % restante no se puede agrupar de ninguna manera.
3. **Por eso cada fase entraba como documento propio**, y por eso existe
   `resolverPorPortafolio` en `src/utils/sigp/radarCorrida.ts`: medido el
   14-nov, 129 documentos eran 113 licitaciones.
4. **El `noticeUID` (`CO1.NTC.*`) también es de fase**, no de licitación — su
   partición es del 18,17 % de los portafolios, al mismo nivel que la de
   `id_del_proceso`. Pero es **el único identificador que comparten el portal y
   el dato abierto**, y donde existe la correspondencia `REQ ↔ NTC` es una
   biyección.
5. **La referencia no es identidad** (trampa 10), ni sola ni «casi siempre».
6. **El correo no trae el portafolio** — *sin verificar*, pero es lo esperable:
   en las tres capturas del portal que tiene este repo no aparece
   (`identidad-radar-raspador.md` §6).

Lo obvio sería emparejar el correo por referencia, o por «el id del proceso». Lo
primero colisiona entre entidades. Lo segundo no existe en el correo, y aunque
existiera no uniría las fases. **El diseño empareja por aviso y sube al
portafolio a través del dato abierto.**

### 5.2 · Antes de la licitación: el mensaje

Cada mensaje se identifica por su `Message-ID` (con respaldo en
`UIDVALIDITY`+`UID`). Un mensaje ya procesado no se vuelve a aplicar: su
identificador queda en el bloque `correo` del documento que tocó. Releer el
buzón entero es inocuo, y es lo que pasa si `UIDVALIDITY` cambia o si una
corrida muere a la mitad — la marca solo avanza cuando la corrida termina.

### 5.3 · La cadena de emparejamiento

Para cada oportunidad extraída, en este orden:

**Vía 1 · El aviso ya está anotado en un documento.** Consulta por
`correo.avisos` (§6.3). Es el camino del segundo correo sobre el mismo aviso.
→ **enriquece**.

**Vía 2 · El puente por el dato abierto.** Se le pregunta al conjunto abierto
por la fila cuya `urlproceso` lleva ese `noticeUID`. Si existe, devuelve
`id_del_proceso` e `id_del_portafolio`, y con eso se entra a la resolución que
**ya existe**: documento por id propio, y si no, documento por portafolio. Es
una lectura de la API abierta, la misma que hace el radar, con su mismo
transporte.

- Si hay documento, **enriquece**. Es el caso que la trampa de las fases
  produce: el correo habla de la fase de oferta y el documento nació de la de
  manifestación, con otro id y el mismo portafolio.
- Si la fila existe y no hay documento, **no crea**: el radar ya la vio y
  decidió no darle nacimiento (filtro o piso), o la va a ver en su próxima
  corrida. Se cuenta, con el motivo.

*Sin verificar: la sintaxis exacta de la consulta SoQL sobre la subcolumna
`.url`. Los conteos de `llave-identidad-licitaciones.md` §0 muestran que es
consultable; la forma se fija al construir.*

**Vía 3 · El dato abierto todavía no lo tiene.** Es el caso por el que este
canal existe, y es el único donde la identidad es **conjetura**. Lo único que
hay para comparar es la llave compuesta que ya se midió: referencia normalizada
+ entidad, con colisión de 0,022 %–0,092 % —entre 7 y 30 veces más sucia que el
portafolio (`llave-identidad-licitaciones.md` §8)—. Tres resultados:

| la llave compuesta encuentra | qué se hace | por qué |
|---|---|---|
| **exactamente un** documento | **no se crea y no se escribe en el documento vivo.** El correo queda como «pendiente de puente» y se reintenta la vía 2 en las corridas siguientes | lo más probable es que sea otra fase de un proceso que ya existe. Nada se escapó: el proceso está en la bandeja. Lo único que se pospone es el enriquecimiento, y esperar al identificador exacto cuesta menos que escribir sobre una conjetura |
| **ninguno** | **se crea** un documento nacido por correo (§5.4) | es el proceso nuevo que el dato abierto aún no publicó |
| **más de uno** | no se crea ni se enriquece; se cuenta como **ambiguo** y se lista en el registro de la corrida | la referencia repetida entre entidades es el caso medido, no un borde |

Un «pendiente de puente» que no encuentra su fila en N días (N por definir con
la primera medición) deja de reintentarse y **se declara**, no desaparece.

**Sin aviso extraíble no hay identidad.** Un correo del que no se pudo sacar el
`noticeUID` no crea ni enriquece, pase lo que pase con la llave compuesta. Se
cuenta en `sin_identidad`.

### 5.4 · El documento que nace por correo

- **Id determinístico desde el aviso**, con prefijo propio —`correo_`— y sufijo
  de hash, por la misma lección de `docIdSecop`. El prefijo distinto de `secop_`
  y de `hist_` es deliberado: el censo de identidad
  (`scripts/sigp/censo-identidad-radar.mjs`) ya reparte por prefijo.
- **El id no cambia nunca**, ni cuando el dato abierto lo alcance. *«Una
  identidad que cambia de un día para otro es otro duplicado con otro nombre.»*
- Nace con `origen: 'secop_ii'` (el origen es la plataforma, no el canal),
  `id_secop: null`, `radar: null`, `estado: 'detectada'`, `consecutivo: ''`,
  `responsable_uid: ''`, `revisado_por: null`, y el bloque `correo` con
  `nacimiento: true` (§6.3).
- Pasa por los **mismos filtros de nacimiento** que el radar —territorio, piso
  de presupuesto, léxico— con la misma función pura, en lo que el correo permita
  evaluar. Lo que no se pueda evaluar porque el correo no trae el dato **nace
  marcado como no evaluado**, no aprobado ni descartado. Cuáles filtros serán
  evaluables: sin verificar (§4.2).

### 5.5 · Cuando el radar alcanza a un nacido por correo

Días después, el radar trae la fila. Su resolución de identidad necesita una
vía más, y el orden importa:

1. documento por id propio — como hoy;
2. documento por portafolio — como hoy;
3. **documento por aviso** (`correo.avisos`) — **nueva**;
4. otra fila de la misma cosecha con el mismo portafolio — como hoy.

**El portafolio va antes que el aviso a propósito.** Si existen las dos cosas
—un documento real por portafolio y un nacido por correo con ese aviso— es que
la vía 3 del §5.3 falló por falso negativo y se creó un duplicado. La fila va al
documento real, y el nacido por correo se **reporta** como duplicado. No se
borra y no se fusiona solo: el panel **propone** descartarlo con el motivo
`DUPLICADO`, que ya existe en `MOTIVOS_DESCARTE`, y lo confirma una persona —el
mismo trato que `CANCELADO_EN_LA_FUENTE`—. Si alguien ya trabajó sobre él, ese
trabajo sigue ahí.

Cuando la vía 3 encuentra al nacido por correo y no hay otro, el radar lo
**adopta** (§7.5).

---

## 6 · Punto 4 · Procedencia por campo

### 6.1 · Los dos patrones que ya existen

**(a) `radar.senal` / `radar.origen_fecha`**, en `ProcedenciaRadar`. Guardan por
qué y cómo **nació** el documento. Es un bloque por documento, se escribe una
vez y está en `CAMPOS_PROTEGIDOS`: *«es historia, no estado»*.

**(b) `manifestacion_registro`** (`RegistroManifestacion`: `{ por, en,
fuente }`). Guarda la procedencia de **un** campo —`cronograma.manifestacion`—,
al lado del dato y sin envolverlo: *«`cronograma.manifestacion` guarda la FECHA;
esto guarda su PROCEDENCIA»*. Su `fuente` es un literal cerrado a propósito.

### 6.2 · Se elige (b), y por qué no (a)

Cada valor que entre por correo lleva **un registro `{ por, en, fuente }` al
lado, con `fuente: 'correo_secop'`**.

Por qué no (a):

1. **Es del documento, no del campo.** Una `senal` por documento no puede decir
   que el objeto vino del dato abierto y el cierre del correo, que es justo el
   caso que va a existir.
2. **Es del nacimiento, y la mayoría de lo que el correo toque no va a nacer por
   correo.** Va a enriquecer documentos que trajo el radar, cuyo bloque `radar`
   está protegido. Para anotar ahí que un valor vino del correo habría que
   reescribir la historia del nacimiento — lo que el bloque existe para impedir.
3. **Llenar `radar` en un documento que el radar no trajo falsearía dos cosas
   que hoy dependen de él**, verificadas en el código: `seccionDe`
   (`bandejaLicitaciones.ts`) reparte la bandeja con `esDelRadar`, y en ese
   mismo archivo la frescura de la fuente abierta se calcula **solo** sobre los
   `esDelRadar`. Un nacido por correo con bloque `radar` haría parecer fresco al
   dato abierto el día que esté atrasado: el instrumento que mide el retraso
   quedaría alimentado por la fuente que no se retrasa.

Por qué (b) sirve tal cual: el dato queda donde todos sus lectores lo buscan,
la procedencia es obligatoria al escribir, y el vocabulario de `fuente` es
cerrado, así que un valor nuevo es un diff que se ve.

La forma coincide con la que `identidad-radar-raspador.md` §4 propuso el 2-dic
—*«un mapa al lado del dato, no envolviendo el dato»*— con una diferencia: allá
colgaba de `radar.procedencia_campos`, y acá cuelga del bloque del propio canal,
por la razón 2. Cada canal es dueño de su bloque, que es además lo que pide el
requisito de reversibilidad de `llave-identidad-licitaciones.md` §7.

### 6.3 · La forma (ilustrativa)

```
correo: {
  nacimiento: true | false,     // ¿este documento lo creó la ingesta de correo?
  avisos: ['CO1.NTC.…'],        // avisos que el correo ha asociado a este documento
  mensajes: [                   // acotado; los más recientes
    { id: '<Message-ID>', recibido_en: …, tipo: 'oportunidad' },
  ],
  campos: {                     // un registro por cada valor que el correo ESCRIBIÓ
    'cronograma.cierre': {
      por: 'correo_secop',      // quién escribió: el actor de sistema
      en: …,                    // cuándo
      fuente: 'correo_secop',   // de dónde salió el valor
      mensaje: '<Message-ID>',  // de cuál correo
      valor: …,                 // lo que se escribió
    },
  },
  leido_sin_escribir: {         // lo que el correo dijo y NO se escribió en el campo vivo
    'cronograma.manifestacion': { en: …, mensaje: …, valor: … },
    'objeto': { en: …, mensaje: …, valor: …, difiere: true },
  },
  puente: { id_del_proceso: …, portafolio: …, visto_en: … } | null,
}
```

Tres reglas:

1. **El registro es obligatorio.** Un valor del correo escrito sin su entrada en
   `correo.campos` es un defecto del escritor, con test: el patch y el mapa se
   construyen en la misma función pura, de modo que no se pueda producir uno sin
   el otro.
2. **El registro guarda el valor que escribió.** Así, cuando el dato abierto
   refresque ese campo, el registro no hay que tocarlo: sigue diciendo qué dijo
   el correo y cuándo, y comparar `valor` con el campo vivo dice si sigue
   vigente o ya es historia. El radar no escribe en este bloque. Y «el dato
   abierto corrigió lo que trajo el correo» queda verificable, no afirmado.
3. **`por` y `fuente` son dos cosas, aunque acá coincidan.** `por` es quién
   escribió; `fuente`, de dónde salió el valor. Coinciden cuando escribe la
   máquina. Dejan de coincidir en el caso del §6.4.

`creado_por` y `actualizado_por` llevan el actor `correo_secop` cuando escribe
este componente — el mismo papel que `ACTOR_RADAR = 'radar_secop'`.

### 6.4 · La fecha de manifestación: lo que el correo NO escribe

Es el caso que más tienta, y hay que cerrarlo antes de que alguien lo
«aproveche».

`cronograma.manifestacion` es **sub-campo de persona**
(`SUBCAMPOS_DE_PERSONA`). Su procedencia es `manifestacion_registro`, cuyo
docblock dice de `fuente`: *«dejarlo como `string` invitaría a escribir "correo"
o "me dijeron", que es justo lo que no debe sostener un dato que decide si un
proceso se puede presentar»*. Y la ausencia de ese registro es lo que hoy
alimenta el motivo `MANIFESTACION_SIN_CONFIRMAR` del semáforo y la cola de
revisión de gerencia: una obligación de una **persona**.

Si el correo escribiera esa fecha, una máquina cerraría una obligación humana
con un dato cuyo formato nadie ha verificado. Así que:

- **el componente no escribe `cronograma.manifestacion` ni
  `manifestacion_registro`. Nunca, ni para llenar un hueco.**
- Si el correo trae la fecha, queda en `correo.leido_sin_escribir` y el panel la
  **muestra como propuesta**: «el correo del día D dice que la manifestación
  vence el día M».
- **Confirmarla es de una persona**, y entonces el registro sería
  `{ por: <uid>, en, fuente: 'correo_secop' }` — `por` y `fuente` ya no coinciden.

Eso último exige **agregar `'correo_secop'` al literal de
`RegistroManifestacion.fuente`**, que hoy es `'portal'` y nada más. El docblock
previó ese acto: *«si algún día hay otra fuente legítima se agrega al literal, y
el compilador obliga a revisar cada lugar que lo lee»*. Un aviso oficial del
sistema no es lo mismo que el «me dijeron» que ese comentario quería evitar,
pero decidir si es fuente suficiente para un dato que define si se puede
presentar **no le toca a este documento**: es la pregunta 6.

---

## 7 · Punto 5 · Convivencia con el radar, y quién gana

### 7.1 · El orden en el día

El radar corre a las 06:30 y a las 14:00, lunes a viernes, hora de Bogotá; la
obligación de cierre, a las 07:00. La ingesta de correo va **después de cada
corrida del radar, con horario propio** —06:45 y 14:15 como propuesta—.

- **Después, y no antes**, porque el dato abierto es el que trae la identidad
  real. Si el radar ya escribió, el correo casi siempre **enriquece** por una
  vía exacta (§5.3). Si el correo fuera primero, crearía con identidad
  conjeturada documentos que el radar tendría que adoptar minutos después: más
  adopciones a cambio de nada. Los 15 minutos no son a ojo: la función del radar
  tiene `timeoutSeconds: 540`, nueve minutos.
- **Con horario propio, y no como paso del radar**, por la razón con la que
  `obligacion.ts` se separó: tiene que correr **aunque el radar se haya
  detenido**. Y acá es el punto entero: el día que el dato abierto falle es el
  día en que la segunda fuente vale.

*Sin verificar: a qué hora del día llegan los correos, y si llegan sábados y
domingos. Con eso medido, el horario se revisa.*

### 7.2 · La regla de precedencia

> **Persona > dato abierto > correo, por campo.
> El correo llena huecos; no reescribe un valor presente, venga de donde venga.
> Si los dos traen el campo y difieren, el campo vivo conserva el del dato
> abierto, el del correo se guarda al lado, y la diferencia se cuenta y se
> muestra. Nadie gana en silencio.**

Por qué el dato abierto va por encima del correo, siendo el correo —se supone—
más rápido:

1. **Uno está medido y el otro no.** El mapeo del dato abierto tiene catorce
   trampas numeradas en la cabecera de `secopMapeo.ts`, cada una con sus cifras.
   Del correo no se ha verificado ni el formato. Poner por encima a la fuente
   que nadie ha leído es apostar.
2. **Uno se relee y el otro es una foto.** El radar vuelve a leer cada proceso
   durante el solape de 45 días porque SECOP corrige después de publicar. Un
   correo es inmutable: dice lo que era cierto cuando se envió. Si el correo
   ganara, un cierre que la entidad corrió quedaría fijado en su valor viejo.
3. **La serie medida sigue siendo comparable.** `diseno-raspador-portal.md` §5
   ya lo argumentó para el portal: cambiar a mitad de camino la fuente de un
   campo que alimenta la clasificación vuelve la métrica incomparable con todo
   lo medido antes.
4. **Es la precedencia que ya estaba escrita** para el otro segundo canal:
   *«datos abiertos es el registro de origen»* y *«la precedencia debe ser por
   campo, no por canal»* (`identidad-radar-raspador.md` §4). El correo no
   inaugura una regla: hereda la existente.
5. **No hace falta construir un árbitro.** Lo que el correo puede tocar cae en
   `CAMPOS_REFRESCABLES` (§7.3), y lo refrescable el radar lo reescribe en su
   siguiente lectura. «El dato abierto gana» ya es lo que el código hace.

Y por qué la persona va por encima de todo: es la regla de este módulo, y no se
discute acá. `SUBCAMPOS_DE_PERSONA` existe para eso.

### 7.3 · En qué grupo de la partición cae cada campo

La partición es la de `radarCorrida.ts`: `CAMPOS_REFRESCABLES`,
`CAMPOS_PROTEGIDOS` y `SUBCAMPOS_DE_PERSONA`.

| campo | grupo hoy | qué puede hacer el correo sobre un documento que YA EXISTE |
|---|---|---|
| `objeto` | refrescable | **completar si falta**. Presente y distinto → se guarda al lado y se cuenta |
| `url_proceso` | refrescable | **completar si falta o si es la genérica de ingreso** (el 0,98 % cuya URL lleva al login) |
| `entidad` (cada sub-campo) | refrescable | **completar si falta** (`''` o el centinela `No Definido` ya normalizado) |
| `categoria_unspsc` | refrescable | **completar si es `null`** — el hueco medido de la trampa 5. No reclasifica: la señal de nacimiento está en `radar` y no se toca |
| `presupuesto_oficial` | refrescable | **completar si es `0`**, que es el centinela de «no hay cifra» |
| `cronograma.publicacion` · `cronograma.cierre` | refrescable | **completar si es `null`**. Presente y distinto → §7.4 |
| `cronograma.manifestacion` · `.sorteo` · `.adjudicacion` | **sub-campo de persona** | **nada. Ni llenar.** Queda en `correo.leido_sin_escribir` (§6.4) |
| `numero_proceso`, `modalidad` | protegido | **nada.** Si difieren se cuentan como cambio material del correo, para que lo mire una persona — el trato que el radar ya le da a `modalidad` |
| `id_secop`, `origen`, `radar`, `consecutivo` | protegido | **nada** |
| `semaforo`, `semaforo_motivos`, `semaforo_version`, `override_manual` | protegido | **nada.** Recalcular el semáforo es un acto explícito (invariante 5) |
| `estado`, `motivo_descarte`, `oferta_neg`, `manifestaciones`, `capacidad_manual`, `activa`, `migrado` | protegido | **nada** |
| `estado_fuente`, `lotes`, `ofertas_recibidas`, `ganador`, `oferta_ganador` | refrescable | **nada**: el correo de oportunidad no los trae |
| `manifestacion_registro`, `revision_gerencia`, `revisado_por`, `revisado_en`, `responsable_uid` | de persona | **nada** |
| **`correo`** (nuevo) | **sin clasificar — y tiene que quedar PROTEGIDO para el radar** | es el único campo del que este componente es dueño |

Resumen: **todo lo que el correo puede escribir en un documento existente está
en `CAMPOS_REFRESCABLES`, y solo para llenar un hueco. No escribe ningún campo
protegido ni ningún sub-campo de persona.** Los protegidos los escribe una sola
vez: al **crear** su propio documento (§5.4), como los escribe el radar al crear
el suyo.

Dos precisiones sobre el chequeo de compilación, verificadas leyendo el código:

- **`_TODOS_LOS_CAMPOS` recorre `keyof LicitacionDetectada`, no
  `keyof Licitacion`.** Vigila lo que el mapeo del radar *produce*. Un campo
  `correo` agregado solo a `Licitacion` **no rompería la compilación**: el truco
  no lo vería. Por eso el componente de correo necesita **su propia partición
  exhaustiva**, sobre su propio tipo de documento, con el mismo truco: cada
  campo es «lo completa el correo» o «el correo no lo toca», y uno sin
  clasificar no compila y se nombra solo. No se reutiliza la del radar por
  estiramiento: son dos escritores con permisos distintos.
- **`manifestacion_registro` no está en la lista literal de
  `CAMPOS_PROTEGIDOS`**, aunque su docblock diga que sí. Está protegido *de
  hecho* —el patch del radar solo recorre las dos listas y el mapeo no produce
  ese campo—, pero no *por la lista*. No cambia nada de este diseño; queda
  anotado porque la partición del correo no puede apoyarse en una protección
  implícita: ahí ese campo va nombrado.

### 7.4 · Cuando los dos traen el campo y difieren

Los tres casos de `diseno-raspador-portal.md` §5, aplicados:

| caso | ejemplo | qué pasa |
|---|---|---|
| **ausencia** | el dato abierto trae `categoria_unspsc` en `null` y el correo trae código | gana la presencia: el correo llena, con su registro |
| **truncamiento** | el correo trae el objeto cortado; el dato abierto, completo | no es conflicto. Queda el completo. *Sin verificar cuál de los dos trunca* |
| **conflicto real** | dos fechas de cierre presentes y con día distinto | **nadie gana en silencio.** El campo vivo conserva el del dato abierto; el del correo queda en `correo.leido_sin_escribir` con `difiere: true`; el registro de la corrida lo cuenta por campo; el panel lo muestra |

El cierre es el conflicto que duele, y la regla de arriba es conservadora a
propósito: la diferencia no se resuelve, **se enseña**. Lo que no se decide acá
es si, habiendo dos fechas de cierre, los avisos de la obligación de cierre
deberían regirse por la **más temprana** mientras nadie lo aclare. Es una
decisión sobre un aviso que les llega a personas: pregunta 7.

Y la discrepancia no es solo un estorbo. Como dice ese mismo §5: *«la diferencia
es el dato que audita la fuente»*. Una diferencia de día en el cierre es una
medición de cuán vieja estaba la foto de alguna de las dos.

### 7.5 · «Los filtros deciden el nacimiento, no la vida», en las dos direcciones

El principio es de `radarCorrida.ts` (v1.2, 4-dic): un documento que ya existe
se refresca siempre, sin importar qué filtro de nacimiento falle hoy.

**Del correo hacia un documento existente.** Los filtros de nacimiento del
correo solo deciden si **crea**. Un documento que ya existe se enriquece
siempre: aunque hoy quede fuera del territorio, bajo el piso o sin coincidencia
de léxico, y aunque esté descartado o cerrado — enriquecer no mueve `estado`.

**Del radar hacia un nacido por correo.** Entra por la vía 3 del §5.5, y por la
lista `soloRefresco` si no pasa los filtros del radar: se refresca igual. El
primer encuentro es una **adopción**, y es la pieza más delicada del diseño. Un
nacido por correo tiene `id_secop: null` y `radar: null`; los dos están en
`CAMPOS_PROTEGIDOS`, y `patchRadarSobreExistente`, tal como está, los contaría
como cambio material **para siempre** y no los escribiría nunca. Hace falta una
regla explícita, pura y con tests:

| estado del nacido por correo | qué hace la adopción |
|---|---|
| **nadie lo ha tocado** (`detectada`, `revisado_por: null`, sin override) | el dato abierto lo **completa como un nacimiento**: `id_secop`, `radar` (con su señal y su portafolio), `numero_proceso`, `modalidad`, y el semáforo recalculado como acto explícito. `correo.nacimiento` sigue en `true`: quién lo vio primero no se reescribe |
| **una persona ya lo movió** | solo se llenan los **huecos** (`id_secop: null` → valor; `radar: null` → bloque). Lo que difiera en `modalidad` o `numero_proceso` se **cuenta** como cambio material y lo decide una persona. El semáforo no se toca |

En los dos casos, lo refrescable se refresca como siempre.

**Lo que este principio no alcanza.** Un nacido por correo que esté **fuera de
la consulta** del radar —otra modalidad, otro territorio, si las áreas de
interés fueran más anchas que el filtro de ingesta— no aparece nunca en una
cosecha y nadie lo adopta. El reintento de la vía 2 puede anotarle el `puente`
(así se sabe que el dato abierto ya lo tiene), pero no lo adopta: adoptar es
escribir campos protegidos y eso es del radar. Esos documentos se **cuentan**.
Si resultan muchos, es un hallazgo sobre la distancia entre las áreas de interés
y el filtro del radar, y se decide con el número.

### 7.6 · Lo que protege la bandeja

- **Un nacido por correo va a la sección de triage, no a Activas.** Hoy
  `seccionDe` manda a `radar` solo lo que cumple `esDelRadar`; con `radar: null`
  caería en `activas` y competiría por el cupo semanal de 5. Es exactamente el
  daño que B.3 existió para evitar (`radar-estado.md` §3: *«escribir antes de
  B.3 es peor que no escribir»*). **El predicado de la bandeja tiene que conocer
  al correo antes de que el correo escriba un solo documento** (§9.2). Es
  compuerta de orden, igual que lo fue B.3.
- **Guarda de volumen.** Cuántos documentos crearía una corrida no se sabe. Un
  tope de documentos nuevos por corrida, constante del código; por encima, la
  corrida **aborta, no recorta** — el criterio de `evaluarVolumen`. El número lo
  pone Giovanny con la primera medición (pregunta 8).
- **Sin marca no escribe.** El componente arranca en **modo censo**: lee, parsea,
  resuelve identidad, cuenta, y lo único que escribe es su registro de corrida.
  Crear o enriquecer licitaciones exige una marca escrita a mano en
  `configuracion/correo_secop` — el acto de la marca del radar
  (`radar-estado.md` §3-bis).
- **Compare-before-write.** Si el correo no cambia nada, no se escribe.
- **Nunca un cero silencioso.** Una corrida sin correos, una que no pudo
  conectar y una que no reconoció el formato se ven distintas en el registro. Un
  buzón sin correos nuevos en N días hábiles se muestra como «no sé», no como
  «no hay nada».

---

## 8 · Punto 6 · El gancho de medición

**No se mide ahora: no hay correos.** Lo que sigue es la definición, escrita
antes de ver un número para que el día que haya datos la cifra no se discuta.

### 8.1 · La pregunta

De un día: ¿cuántos procesos trae el correo, y cuántos trae solo el dato abierto?

### 8.2 · La unidad y la llave del cruce

- **Se cruza por aviso (`noticeUID`)**, porque es lo único que los dos canales
  comparten. Ni por referencia ni por fecha: la fecha no coincide entre canales
  (`llave-identidad-licitaciones.md` §8).
- **Se reporta por licitación** donde se pueda: los avisos se colapsan por
  `id_del_portafolio` cuando el dato abierto lo da. Un proceso tiene entre 1,16
  y 1,50 filas según la ventana; contar avisos sobrestima procesos. Las dos
  cifras van juntas, nunca una sola.
- **No se cruza contra la colección `licitaciones`.** Eso mediría los filtros de
  nacimiento, no las fuentes: una corrida del radar ve 6.278 filas y la
  colección entera ronda los 730 documentos (medido el 5-dic, docblock de
  `RefrescoFueraDeFiltro`). Se cruza **antes** de cualquier filtro.

### 8.3 · Los conjuntos, para un día D (fecha civil de Bogotá)

| conjunto | definición |
|---|---|
| **C(D)** | avisos distintos en los correos de oportunidad **recibidos** el día D (`INTERNALDATE`) que pasaron autenticidad. Lo deja contado la corrida |
| **A(D)** | avisos distintos de las filas del dato abierto con `fecha_de_publicacion_del` = D, **dentro del filtro de ingesta del radar**, leídos en el corte |
| **el corte** | **D + 7 días**. El dato abierto se completa tarde; leído el mismo día mide la latencia, no la cobertura. Se lee dos veces —el día D tras la corrida de las 14:15, y en D+7— y las dos lecturas se guardan |

Las dos cohortes no son la misma población —una es por fecha de recepción, la
otra por fecha de publicación— y **no se fuerzan a serlo**. Cada una se cruza
contra la otra fuente con una ventana.

**Mirando desde el correo** — cada aviso de C(D) se busca en el dato abierto
**completo**, no en la cosecha del radar:

| celda | significado | denominador |
|---|---|---|
| **C1** | está en el dato abierto y dentro del filtro del radar | C(D) cruzable |
| **C2** | está en el dato abierto pero **fuera** del filtro del radar | C(D) cruzable |
| **C3** | **no está** en el dato abierto en D+7 | C(D) cruzable |
| *no cruzable* | correo sin `noticeUID` extraíble | C(D) total — se reporta aparte y **sale** del denominador de las otras tres |

**C3 es «lo que solo trae el correo»**: lo que se escapaba. **C2 no lo es**: el
dato abierto lo tiene y el radar no lo pide; eso habla del filtro del radar, no
de la fuente.

**Mirando desde el dato abierto** — cada aviso de A(D) se busca entre los
correos recibidos en [D − 2, D + 7]:

| celda | significado | denominador |
|---|---|---|
| **A1** | llegó correo | A(D) cruzable |
| **A2** | **no llegó correo** | A(D) cruzable |
| *no cruzable* | fila cuya URL no trae `noticeUID` (el 1,72 % medido) | A(D) total — aparte |

**A2 es «lo que trae solo el dato abierto».** Antes de leerlo como una falla del
correo se parte en dos: los que caen en un código UNSPSC de las áreas de interés
configuradas (deberían haber llegado) y los que no (era esperable). Solo lo
primero es una pérdida del canal; lo segundo es la medida de qué tan mal están
configuradas las áreas.

**Y de los que están en los dos** (C1): cuántos días separan la recepción del
correo de la primera aparición de la fila en una cosecha del radar. Es la
ventaja en días, con mediana y reparto, no un promedio solo. Mide además algo
que este repo nunca midió: la variación del retraso de la fuente, hoy un
supuesto parejo de dos días.

### 8.4 · Cómo se lee, y qué no dice

- **Las cifras van como cuentas con su denominador al lado**, no como
  porcentaje suelto. Un día puede traer diez correos; «el 30 %» de diez es tres
  procesos.
- **Un día no es una tasa.** La definición es por día para que sea repetible; se
  corre varios días hábiles consecutivos y se reportan todos, sin promediar un
  día raro con los demás.
- **No mide el recall del canal contra la realidad**, sino una fuente contra la
  otra. Lo que no publica ninguna de las dos no existe para esta medición.
- **Depende de cómo estén configuradas las áreas de interés ese día.** Si se
  reconfiguran, la serie se corta y se anota la fecha — como
  `vocabulario_version` en el radar.

### 8.5 · Dónde queda el gancho

- La corrida deja en su registro (`configuracion/correo_secop`), por día: los
  avisos de C(D), su hora de recepción y las cuentas del §9.6.
- El cruce contra el dato abierto y la lectura en D+7 los hace un **script de
  solo lectura**, corrido a mano con la llave de lectura, como los censos que ya
  existen. **No es una tarea programada**: es una medición, y se archiva cuando
  conteste.

### 8.6 · Qué se decide con cada resultado, escrito antes de verlo

| si resulta que | entonces |
|---|---|
| **C3 es cero o casi**, y la ventaja en días también | el correo no trae nada que el dato abierto no tenga. El canal no se justifica como detección; quedaría, a lo sumo, por lo que traiga de manifestación (§6.4) |
| **C3 es cero pero la ventaja es de uno o más días** | el canal vale por la anticipación, no por la cobertura. Con una mínima cuantía que llega con 4 días útiles de mediana (`ventana-util-radar.md` §3), un día pesa |
| **C3 no es cero** | el dato abierto pierde o tarda más de siete días con procesos reales. Se cruza con la serie de `docs/tamano-dataset-serie-diaria.md` |
| **A2 dentro de las áreas de interés no es cero** | el correo no es confiable como única vía. La frase «reemplaza al raspador como vía de que no se escape nada» se revisa con ese número |
| **A2 fuera de las áreas es grande** | las áreas están mal configuradas, y se corrigen en SECOP antes de sacar ninguna otra conclusión |

Los umbrales numéricos de «casi cero» y «grande» **no se fijan acá**: no hay con
qué. Se fijan antes de leer el primer resultado, por escrito, como se hizo en
`tamano-dataset-serie-diaria.md` §4-bis (pregunta 10).

---

## 9 · Lo que este diseño le exige al resto del repositorio

Nada de esto se hace ahora. Va listado porque aprobar el diseño es aprobar
también estas consecuencias, y cada una es su propio PR.

### 9.1 · Tipos (`src/types/sigp/licitacion.ts`)

- El bloque `correo` en `Licitacion`, opcional —los documentos existentes no lo
  tienen—, con un predicado `esDelCorreo` que compare con `!=` y no con `!==`,
  por la razón escrita en `esDelRadar`.
- `'correo_secop'` en el literal de `RegistroManifestacion.fuente`, **solo si la
  pregunta 6 se contesta que sí**.

### 9.2 · La bandeja (`src/utils/sigp/bandejaLicitaciones.ts`) — va PRIMERO

`seccionDe` tiene que mandar a triage lo que nació por correo y nadie revisó.
**En producción antes de que el componente escriba**, por lo dicho en §7.6. La
frescura de la fuente abierta sigue calculándose solo sobre `esDelRadar`.

### 9.3 · El radar (`src/utils/sigp/radarCorrida.ts`, `functions-radar/`)

- La vía «por aviso» en la resolución de identidad, en el orden del §5.5.
- La regla de adopción del §7.5.
- **Que un `null` del dato abierto no vacíe lo que el correo llenó.** Hoy
  `patchRadarSobreExistente` escribiría el `null` del origen sobre un
  `cronograma.cierre` que el correo completó, porque `preservandoLoDePersona`
  solo cubre los tres sub-campos de persona. La regla ya está enunciada en ese
  archivo —*«el origen puede LLENAR un hueco, nunca VACIAR lo que alguien
  llenó»*— y hay que extenderla a los campos con registro en `correo.campos`. Un
  **valor** del dato abierto sí reemplaza al del correo; un vacío, no.
- `correo` clasificado como protegido para el radar.

Son cambios al componente que hoy está en producción. No son «de paso».

### 9.4 · El componente

- **Codebase propio**, `functions-correo/`, con su build y su despliegue
  independiente — lo que `functions-radar/` hizo respecto de `functions/`.
  Propio y no dentro de `radar` porque trae una dependencia que el radar no debe
  cargar y porque procesa contenido de terceros. **Exige una entrada nueva en
  `firebase.json`**, que hoy no se toca.
- Cuenta de servicio `correo-secop@` (§3.5): acto de IAM de la cuenta
  propietaria, previo al despliegue. Que el deploy falle si no existe es lo
  correcto.
- **Lista blanca de rutas propia**, con su test que lee el fuente:
  `licitaciones/{docId}` y `configuracion/correo_secop`. Nada más; ninguna
  subcolección.
- **Reglas de Firestore: no hace falta ninguna nueva**, verificado leyendo
  `firestore.rules`: `configuracion/{docId}` ya es legible por `accesoSIGP()`, y
  el componente escribe con Admin SDK, que omite las reglas — por eso su límite
  es la lista blanca y no una regla.
- **Índices:** las consultas son de un solo campo (`correo.avisos`). *Sin
  verificar contra producción que no pida índice; el precedente es la consulta
  por `radar.portafolio`.*

### 9.5 · Dependencias — requiere aprobación explícita de dependencia nueva

Node no trae cliente IMAP ni lector de MIME. Hay dos caminos y **ninguno está
aprobado**:

| camino | qué exige | lo que compra y lo que cuesta |
|---|---|---|
| **una librería cliente IMAP, y posiblemente otra para leer MIME** | **aprobación explícita de dependencia nueva** — en este proyecto es compuerta real (CLAUDE.md: «sin nuevas dependencias salvo aprobación explícita»). Candidatas **sin evaluar**: ni licencia, ni mantenimiento, ni tamaño | resuelve literales, codificaciones y juegos de caracteres, que es donde se falla en silencio. A cambio la librería **sabe** hacer `STORE`, `EXPUNGE` y `APPEND`: la incapacidad depende de la puerta única |
| **un cliente mínimo propio sobre `node:tls`** | ninguna dependencia | solo sabe decir los seis verbos del §3.3: la incapacidad es más fuerte. A cambio, el MIME se lee a mano |

La elección es más informada **después** del paso C0: si el correo real es un
`text/plain` simple, el segundo camino es razonable; si es HTML multiparte con
codificaciones mezcladas, no. No se decide antes de verlo (pregunta 5).

### 9.6 · El registro de la corrida

En `configuracion/correo_secop`, con historial acotado, como
`configuracion/radar_secop`. Por corrida: mensajes vistos · por tipo ·
rechazados por autenticidad · sin identidad · oportunidades extraídas ·
enriquecidos (por vía) · creados · pendientes de puente · ambiguos · sin cambio
· discrepancias por campo · cambios materiales · campos no extraídos, por campo
· huella de estructura · avisos del día para el §8. Y la marca: `UIDVALIDITY` y
último `UID`.

---

## 10 · Orden de construcción

Cada paso necesita su propio OK. **Ninguno empieza hasta que se cumplan las
compuertas del §12.** Los tres primeros no tocan el buzón.

| paso | qué | ¿toca el buzón? | ¿escribe licitaciones? |
|---|---|---|---|
| **C0** | Giovanny entrega correos reales en su original completo; se contesta el §4.2 y **se corrige este documento** con lo que se vea. Cero código | no (lo hace una persona) | no |
| **C1** | el parser puro, sobre esos correos guardados como fixtures —fuera del repo si traen datos comerciales, como `_datos/`— | no | no |
| **C2** | la capa pura de decisión: identidad, plan de escritura, partición propia, adopción. Y los cambios del §9.1 a §9.3 | no | no |
| **C3** | el transporte IMAP detrás de la puerta única, en **modo censo**. Verificación humana en el webmail (§3.3). Primera medición del §8 | **sí** | no |
| **C4** | escritura habilitada por el acto de la marca | sí | **sí** |

C3 es el primer paso que necesita la credencial, la cuenta de servicio y un
despliegue. C4 no necesita código nuevo: necesita un acto de una persona.

---

## 11 · Lo que este diseño no decide

1. **La credencial.** No existe para este frente y no se pidió. No está en
   ningún archivo. La entrega Giovanny, aparte, directamente al entorno del
   componente.
2. **El OK de Giovanny.** Este documento es lo que se aprueba o se mata. Que
   exista no autoriza a construir nada, ni siquiera C1.
3. **El formato real del correo.** Todo el §4 y la vía por aviso del §5 son
   condicionales a lo que muestre el primer correo. Si no trae un enlace con
   `noticeUID`, la identidad vuelve a ser conjetura en todos los casos y el
   diseño se rehace desde el §5.

Y además:

4. **Si el uso de las notificaciones tiene alguna restricción en los términos.**
   La lectura favorable es de este frente, no de un abogado (§1).
5. **Qué se hace con las adendas y los demás correos** que no son de
   oportunidad. Se cuentan; procesarlos es otro bloque.
6. **Los números**: tope de volumen, días de reintento del puente, días sin
   correo que disparan el «no sé», umbrales del §8.6.

---

## 12 · Las compuertas

**Para empezar a construir** (cualquier paso, incluido C1):

1. **El buzón existe con su credencial**, entregada por Giovanny al entorno y no
   a un archivo ni a un mensaje.
2. **Giovanny aprueba este diseño**, con un OK aparte y explícito.
3. **Hay correos reales** para contestar el §4.2 (paso C0).

**Para el paso C3 en adelante:**

4. **Aprobación explícita de la dependencia nueva**, o la decisión de no usarla
   (§9.5).
5. **La cuenta de servicio `correo-secop@`** creada por la cuenta propietaria.
6. **La bandeja ya sabe recibir lo nacido por correo**, en producción (§9.2).

**Para cualquier despliegue:**

7. **El componente no despliega nada por su cuenta.** Todo despliegue —el
   codebase nuevo, los cambios al radar, la entrada en `firebase.json`— sale por
   el turno de despliegue que el proyecto ya tiene, con su guion y sus tres
   credenciales separadas: `docs/sesion-propietario.md`. Lo corre Giovanny, con
   su sesión nominal, desde el clon de despliegue, y queda en la bitácora.
8. **Sin marca no escribe.** Aun desplegado, el componente no crea ni enriquece
   licitaciones hasta el acto de la marca (§7.6).

Y una que no es de este componente pero lo acompaña: **el raspador sigue detrás
de su compuerta legal.** Aprobar el correo no la mueve.

---

## 13 · Preguntas abiertas

Para que las conteste una persona. Ninguna se resolvió por suposición.

1. **¿Se aprueba este diseño para construir, y hasta qué paso?** (C0–C2 no
   tocan el buzón; C3 y C4 sí.)
2. **¿Dónde vive la contraseña: `.env` del codebase, como el app token, o Secret
   Manager?** El segundo pide un permiso más en IAM.
3. **¿El hosting permite suspender el envío saliente de la cuenta `secop@`, o
   darle una credencial que solo lea?** Si no, la contraseña que se entregue
   sirve para enviar como NEG y para borrar, y lo único que lo impide es el
   código del componente (§3.2). Hay que mirarlo en cPanel o preguntarlo a
   Latinoamérica Hosting.
4. **¿Quién vacía el buzón, y cuándo?** El componente no borra nunca. Un buzón
   que se llena rebota correos, y eso es una pérdida silenciosa de alertas. Hace
   falta saber la cuota y decidir quién depura, a mano.
5. **¿Se aprueba una dependencia nueva para IMAP y MIME, o se escribe un cliente
   mínimo propio?** Se contesta mejor con un correo real a la vista (§9.5).
6. **¿Un aviso oficial por correo es fuente suficiente para la fecha límite de
   manifestación?** Si sí, se agrega `'correo_secop'` al literal de
   `RegistroManifestacion.fuente` y una persona puede confirmar la fecha citando
   el correo. Si no, el correo solo la muestra y hay que confirmarla contra el
   portal, como hoy (§6.4).
7. **Si el correo y el dato abierto traen fechas de cierre distintas, ¿los
   avisos de la obligación de cierre se rigen por la más temprana mientras nadie
   lo aclare?** Hoy el diseño solo muestra la diferencia (§7.4).
8. **¿Cuál es el tope de documentos nuevos por corrida?** Se propone fijarlo
   tras la primera semana en modo censo, con el volumen real.
9. **¿Se envía la consulta a Colombia Compra**
   (`docs/consulta-colombia-compra-acceso.md`) preguntando qué eventos notifica
   el sistema y con qué frecuencia? Lleva redactada desde el 14-nov.
10. **¿Qué umbrales de la medición del §8 hacen que el canal se mantenga, se
    amplíe o se apague?** Se escriben antes de leer el primer resultado.
11. **¿Redirigir las notificaciones de SECOP a `secop@` le quita a alguien algo
    que hoy recibe?** Según la documentación citada en el anexo «Suscribir»,
    todas las alertas de la cuenta Proveedor van al «correo electrónico para
    notificaciones» y ahí se eligen los usuarios que las reciben. *Sin
    verificar* si ese cambio mueve también los correos de **adendas** de los
    procesos en los que NEG ya está participando. Si los mueve a un buzón que
    solo lee un programa que en esta versión no procesa adendas, se pierde un
    aviso que hoy le llega a una persona. Hay que mirarlo en la configuración de
    la cuenta **antes** de cambiar nada.
12. **¿Quién reconfigura las áreas de interés, con qué códigos, y queda escrito
    en algún lado?** La medición del §8 depende de esa configuración, y cada
    cambio corta la serie.
13. **¿Los correos del buzón viejo se reenvían al nuevo para tener muestra
    histórica?** Serviría para C0. Es una regla de reenvío de correo: decisión y
    acto de una persona.
14. **¿La ingesta corre también sábados y domingos?** El radar no. Depende de
    cuándo envía SECOP, que está sin verificar.

---

## 14 · Lo que este diseño NO hace, escrito para que no se proponga de nuevo

- **No abre el enlace del correo.** Ni «solo para completar un campo». Eso es el
  raspador y tiene su compuerta.
- **No usa la cuenta Proveedor de NEG**, ni para leer ni para suscribirse.
- **No envía correo.** Ni acuses, ni reenvíos, ni alertas. Los avisos a personas
  son de la obligación de cierre, que tiene su componente y su cuenta.
- **No borra, no mueve y no marca correo.**
- **No escribe la fecha de manifestación** ni ningún otro dato de persona.
- **No cambia `estado`.** No descarta, no admite, no propone por su cuenta.
- **No fusiona ni borra documentos.** Un duplicado se reporta y lo cierra una
  persona.
- **No reemplaza al radar.** Si el buzón calla, el dato abierto sigue siendo la
  fuente — y al revés.
- **No decide que el correo «no deja escapar nada».** Eso lo dice la medición
  del §8, o no lo dice nadie.

---

## Cómo se escribió

Sin credencial, sin acceso al buzón y sin un correo de muestra. Leído para este
diseño, todo sobre `origin/main` del 7-dic-2026 (`46e4a91`):

- `src/types/sigp/licitacion.ts` — `Licitacion`, `ProcedenciaRadar` (docblock de
  `portafolio`), `RegistroManifestacion`, `esDelRadar`, `MOTIVOS_DESCARTE`.
- `src/utils/sigp/radarCorrida.ts` — `CAMPOS_REFRESCABLES`,
  `CAMPOS_PROTEGIDOS`, `_TODOS_LOS_CAMPOS`, `SUBCAMPOS_DE_PERSONA`,
  `patchRadarSobreExistente`, `resolverPorPortafolio`, `planearEscritura`.
- `src/utils/sigp/secopMapeo.ts` (cabecera y `LicitacionDetectada`),
  `radarRutas.ts`, `bandejaLicitaciones.ts` (`seccionDe` y la frescura).
- `functions-radar/src/index.ts` y `obligacion.ts` — cuentas de servicio,
  puertas de lectura y escritura.
- `firestore.rules` (solo el match de `configuracion`) y `firebase.json` (solo
  los codebases). No se modificó ninguno.
- `docs/`: `radar-estado.md`, `diseno-raspador-portal.md`,
  `diseno-raspador-enriquecimiento.md`, `terminos-secop-acceso-automatizado.md`,
  `identidad-radar-raspador.md`, `llave-identidad-licitaciones.md`,
  `ventana-util-radar.md`, `tamano-dataset-serie-diaria.md`,
  `radar-cuenta-de-servicio.md`, `sesion-propietario.md`.

Las cifras citadas son de esos archivos, con su denominador, y no se volvieron a
medir. Lo que se afirma del protocolo IMAP sale del estándar (RFC 3501) y **no
se probó contra el servidor de NEG**. Lo que se dice de cPanel es lo habitual en
ese producto y **no se verificó en este hosting**.
