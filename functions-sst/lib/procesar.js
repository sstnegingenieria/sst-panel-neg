'use strict';

const { evaluar } = require('./evaluar');
const { huellaDeFuentes } = require('./fuentes');
const { aplicar } = require('./aplicar');

/** Lee el documento VIGENTE (no el del evento), lo evalúa y aplica. */
async function procesar({ id, db, almacen, bucket, hostEmulador, fecha, borrar }) {
  const snap = await db.collection('formularios').doc(id).get();
  if (!snap.exists) return { enlazado: false, razon: 'documento_borrado' };
  const datos = snap.data();
  const plan = await evaluar({ id, datos, almacen, bucket, hostEmulador });
  if (plan.accion === 'nada') return { enlazado: false, razon: plan.razon };
  return aplicar({
    id, plan, huella: huellaDeFuentes(datos), db, almacen, bucket, hostEmulador, fecha, borrar,
  });
}

module.exports = { procesar };
