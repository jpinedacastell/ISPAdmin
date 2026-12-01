// ANTES: así se registraba un pago en ISPAdmin (src/services/facturacionService.js,
// registrarPagoFactura) con dos tareas extra que el sistema necesitaba:
// enviar el recibo por WhatsApp y actualizar el resumen del dashboard.
// Todo pasa dentro de la misma petición y de la misma transacción.

async function registrarPago({ db, whatsapp, facturaId, monto, usuario }) {
    return db.transaccion(async (tx) => {
        await db.consultar();
        const factura = tx.buscar('facturas', facturaId);
        if (!factura) throw new Error('Factura no encontrada');
        const cliente = tx.buscar('clientes', factura.cliente_id);

        // Se lee la configuración de la BD en cada pago
        const config = await db.leerConfiguracion();

        tx.actualizar('facturas', facturaId, { estado: 'pagada', monto_pagado: monto, fecha_pago: new Date().toISOString().slice(0, 10) });
        tx.insertar('movimientos', { tipo: 'ingreso', monto, factura_id: facturaId, cliente_id: cliente.id, usuario_id: usuario.id });
        await db.consultar();

        // El administrador espera a que WhatsApp conteste.
        // Si WhatsApp falla, la transacción se deshace y el pago se pierde.
        await whatsapp.enviar(cliente.telefono, `${config.nombreSistema}: recibimos su pago de ${config.moneda} ${monto}`);

        // Y también espera a que se recalcule el dashboard
        const resumen = await db.calcularResumen();

        return { ok: true, resumen };
    });
}

module.exports = { registrarPago };
