// DESPUÉS: la petición solo hace lo que el administrador necesita ver al momento:
// guardar el pago y el movimiento. Lo demás se avisa con un evento.

const { publicar } = require('./colaEventos');
const { EVENTOS, crearEvento } = require('./eventos');

async function registrarPago({ db, facturaId, monto, usuario }) {
    return db.transaccion(async (tx) => {
        await db.consultar();
        const factura = tx.buscar('facturas', facturaId);
        if (!factura) throw new Error('Factura no encontrada');

        tx.actualizar('facturas', facturaId, { estado: 'pagada', monto_pagado: monto, fecha_pago: new Date().toISOString().slice(0, 10) });
        tx.insertar('movimientos', { tipo: 'ingreso', monto, factura_id: facturaId, cliente_id: factura.cliente_id, usuario_id: usuario.id });
        await db.consultar();

        // Se guarda en la misma transacción: o queda el pago con su evento, o no queda nada
        publicar(tx, crearEvento(EVENTOS.PAGO_REGISTRADO, { facturaId, clienteId: factura.cliente_id, monto }));

        return { ok: true };
    });
}

module.exports = { registrarPago };
