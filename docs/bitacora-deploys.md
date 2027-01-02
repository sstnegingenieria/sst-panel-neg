# Bitacora de despliegues de firestore.rules

Una linea por deploy, escrita por scripts/deploy-reglas.ps1 (unico camino para desplegar reglas).

> ## PENDIENTE DE DESPLEGAR: el proximo deploy lleva DOS cambios
>
> Al 27-dic-2026 hay dos commits de `firestore.rules` **mergeados en main y
> NUNCA desplegados**. El proximo `deploy-reglas.ps1` publica LOS DOS en el
> mismo acto — no solo el que uno tenga en la cabeza:
>
> | Commit | PR | Que cambia | Superficie |
> |---|---|---|---|
> | `95d57df` (26-dic) | #338 | `observacion_contratista` en `verificaciones_sst` | **SST** |
> | (merge de la Parte A) | #348 | `asignaLicitacion()` + clausula de asignacion | Licitaciones |
>
> Por eso el PR que se declara al desplegar es **`338, 348`** (el script acepta
> varios) y hay que **probar LAS DOS superficies** despues del deploy, no solo
> la propia. La de SST es la que nadie estaria mirando.
>
> Esta nota se escribio a mano y puede quedar vieja: la verdad en vivo la da
> `scripts/verificar-reglas-post-merge.ps1 -LlaveLectura <ruta>`, y el propio
> `deploy-reglas.ps1` lista en su paso 4 los commits mergeados-sin-desplegar.
> **Borrar este bloque cuando el deploy quede hecho** (su fila de abajo lo
> prueba).

| Fecha (UTC) | Commit | PR(s) | Ruleset nuevo | Ruleset anterior | Quien | Post-verificacion |
|---|---|---|---|---|---|---|
| 2026-10-31T21:34:54Z | 5759a0a | #192 #196 | aa5cf972-f54f-42f6-9bf5-0d80718090fa | 376b6fbb-ab7d-456a-ac01-a62d39553a49 | NEG Ingenieria | byte-identica |
| 2026-10-31T21:48:27Z | 699f650 | #199 #200 | 1380d275-68d8-4da8-8746-a81d988baa0f | aa5cf972-f54f-42f6-9bf5-0d80718090fa | NEG Ingenieria | byte-identica |
| 2026-11-03T21:41:34Z | 9c53f91 | #207 | 0b2687f0-67bc-4b76-93a9-e84d23874552 | 1380d275-68d8-4da8-8746-a81d988baa0f | NEG Ingenieria | byte-identica |
| 2026-11-08T02:13:20Z | 411f846 | #215 | 50ea8a91-36a1-482f-8d96-a151e4ea473d | 0b2687f0-67bc-4b76-93a9-e84d23874552 | NEG Ingenieria | byte-identica |
| 2026-11-08T04:19:46Z | 633edf0 | #216 | 5ce591ba-8c47-40ca-b54a-2e6da27ea112 | 50ea8a91-36a1-482f-8d96-a151e4ea473d | NEG Ingenieria | byte-identica |
| 2026-11-08T05:21:55Z | 7bfad92 | #217 | f583d1c2-f3de-408e-9509-7eb0a098d1a2 | 5ce591ba-8c47-40ca-b54a-2e6da27ea112 | NEG Ingenieria | byte-identica |
| 2026-11-08T20:53:10Z | 1dd3fb6 | #219 | 198a6d9f-85de-4e03-8406-422ec32c53f3 | f583d1c2-f3de-408e-9509-7eb0a098d1a2 | NEG Ingenieria | byte-identica |
| 2026-11-09T01:50:20Z | 049ad42 | #223 | f9496c6a-0a2b-475b-b612-a0d9586a472e | 198a6d9f-85de-4e03-8406-422ec32c53f3 | NEG Ingenieria | byte-identica |
| 2026-12-09T00:39:26Z | 8d170d7 | #224 #304 #312 #322 | 5533382c-79ab-4f12-aade-61cca2919b4a | f9496c6a-0a2b-475b-b612-a0d9586a472e | giovanny.montes@negingenieria.com | byte-identica |
| 2026-12-27T03:00:48Z | 07f4e17 | #338 #348 | 14248634-48ed-4dc7-8338-e1ac6eca13db | 5533382c-79ab-4f12-aade-61cca2919b4a | giovanny.montes@negingenieria.com | byte-identica |
| 2026-12-27T19:39:43Z | ee71547 | #351 | 261115b6-4154-4cee-bebe-fe15281bdf78 | 14248634-48ed-4dc7-8338-e1ac6eca13db | giovanny.montes@negingenieria.com | byte-identica |
| 2027-01-02T13:42:09Z | e6ff63b | #362 | 8bce4cd2-0741-42e9-9865-fb1e6a1a0bc7 | 261115b6-4154-4cee-bebe-fe15281bdf78 | giovanny.montes@negingenieria.com | byte-identica |
