// @ts-check
// Arma el estado de cuenta de un cliente a partir de sus facturas y los pagos registrados.
// No conoce la base de datos: recibe filas ya leídas y devuelve lo que se muestra.

const aDinero = (valor) => Math.round((Number(valor || 0) + Number.EPSILON) * 100) / 100;

/**
 * @param {any} factura fila de facturasDeCliente
 */
function filaFactura(factura) {
    const total = aDinero(Math.max(Number(factura.monto || 0) - Number(factura.descuento_monto || 0), 0));
    const pagado = aDinero(Number(factura.monto_pagado || 0) + Number(factura.credito_aplicado || 0));
    const saldo = factura.estado === 'pagada' ? 0 : aDinero(Math.max(total - pagado, 0));

    let estado = factura.estado;
    if (estado !== 'pagada' && pagado > 0) estado = 'pago_parcial';

    return {
        id: factura.id,
        numero: factura.numero_factura,
        mes: String(factura.mes_facturado).slice(0, 7),
        vencimiento: factura.fecha_vencimiento,
        total,
        pagado,
        saldo,
        estado
    };
}

/**
 * @param {{ facturas: any[], pagos: any[], saldoFavor?: number }} datos
 */
function armarEstadoCuenta({ facturas, pagos, saldoFavor = 0 }) {
    const filas = facturas.map(filaFactura).sort((a, b) => a.mes.localeCompare(b.mes) || a.id - b.id);
    const abonos = pagos
        .map((pago) => ({
            fecha: pago.fecha,
            factura: pago.numero_factura || `#${pago.factura_id}`,
            monto: aDinero(pago.monto),
            comprobante: pago.comprobante_archivo || null
        }))
        .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

    const sumar = (lista, campo) => aDinero(lista.reduce((suma, fila) => suma + fila[campo], 0));
    const pendientes = filas.filter((fila) => fila.saldo > 0);

    return {
        facturas: filas,
        abonos,
        totales: {
            facturado: sumar(filas, 'total'),
            pagado: sumar(abonos, 'monto'),
            saldoPendiente: sumar(pendientes, 'saldo'),
            facturasPendientes: pendientes.length,
            saldoFavor: aDinero(saldoFavor)
        }
    };
}

module.exports = { armarEstadoCuenta };
