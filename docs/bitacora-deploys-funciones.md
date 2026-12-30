# Bitacora de despliegues de Cloud Functions

Una linea por deploy, escrita por scripts/deploy-funciones.ps1.
El deploy de reglas tiene su propia bitacora (docs/bitacora-deploys.md): son dos
artefactos distintos y mezclarlos haria mentir a las dos tablas.

| Fecha (UTC) | Codebase | Commit | PR(s) | Funciones | Nuevas | Quien | Post-verificacion |
|---|---|---|---|---|---|---|---|
| 2026-11-11T06:08:37Z | radar | 217cd61 | #239 #242 #245 | 2 | lic-ingerirRadarSecopManana lic-ingerirRadarSecopTarde | giovanny.montes@negingenieria.com | OK |
| 2026-11-12T03:24:30Z | radar | 90b8c3c | #251 #252 | 2 | - | giovanny.montes@negingenieria.com | OK |
| 2026-11-14T05:16:21Z | radar | b155e0c | #271 #276 | 2 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-10T00:49:20Z | radar | 44e159d | #279 #303 #304 #310 #312 #316 | 3 | lic-avisarCierreLicitaciones | giovanny.montes@negingenieria.com | OK |
| 2026-12-20T19:45:27Z | radar | d75deeb | #335 #330 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-26T15:17:29Z | radar | dbdd402 | #340 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-26T17:13:30Z | radar | 39be9fa | #340 | 3 | - | giovanny.montes@negingenieria.com | OK |

## Aclaraciones (anexadas, la tabla no se edita)

**Las dos filas del 26-dic-2026 declaran el mismo PR (#340) y solo UNA lo contiene.**
La columna PR(s) la teclea quien despliega; la que no miente nunca es Commit,
porque el script aborta si `HEAD != origin/main` o el arbol esta sucio.

- **15:17:29Z, commit `dbdd402`** — se corrio ANTES de que el #340 estuviera en
  `main`. `dbdd402` es el estado del #335: entre `d75deeb` (fila del 2026-12-20)
  y `dbdd402` no hay un solo commit que toque `functions-radar/` ni ninguno de
  los 8 archivos de `src/` que ese codebase importa, y su horario seguia siendo
  `'30 6 * * 1-5'` / `'0 14 * * 1-5'`. Fue un **re-despliegue del mismo codigo**:
  las 3 funciones quedaron ACTIVE y nada se rompio, pero **no puso la Fase 1 en
  vivo** pese a la etiqueta.
- **17:13:30Z, commit `39be9fa`** — este SI. `39be9fa` es el merge del #340 y
  trae el horario diario (`'30 6 * * *'` / `'0 14 * * *'`), `SIPRA` en el lexico
  y los avisos de cierre con los roles nuevos.

Leccion para la tabla: dos filas seguidas con el mismo PR y distinto commit
significan que la primera se adelanto al merge. Comparar el commit contra
`main`, no la etiqueta.
| 2026-12-27T19:37:01Z | radar | 5a2ee74 | #331 #346 #347 #348 #349 #350 #352 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-28T00:46:52Z | radar | b510483 | #353 #354 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-29T03:00:03Z | radar | 50c76d3 | #359 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-29T05:59:27Z | radar | 27a25a7 | #355 #358 #361 | 3 | - | giovanny.montes@negingenieria.com | OK |
| 2026-12-30T22:42:07Z | radar | 6931e44 | #366 #368 #370 | 3 | - | giovanny.montes@negingenieria.com | OK |
