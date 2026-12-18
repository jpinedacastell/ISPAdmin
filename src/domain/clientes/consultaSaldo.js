// @ts-check
// Lo que ve el cliente en su enlace de consulta. Sale del estado de cuenta,
// pero sin apellido, teléfono, DNI ni comprobantes.

const crypto = require('crypto');

const TOKEN_PATRON = /^[A-Za-z0-9_-]{32}$/;
const ABONOS_A_MOSTRAR = 5;

/** 24 bytes al azar en base64url: 32 caracteres. */
const nuevoToken = () => crypto.randomBytes(24).toString('base64url');

/** @param {unknown} token */
const tokenValido = (token) => typeof token === 'string' && TOKEN_PATRON.test(token);

const primerNombre = (nombre) => String(nombre || '').trim().split(/\s+/)[0] || 'cliente';

/**
 * @param {{ cliente: any, facturas: any[], abonos: any[], totales: any }} estadoCuenta
 * @param {string} hoy YYYY-MM-DD
 */
function armarConsulta({ cliente, facturas, abonos, totales }, hoy) {
    const pendientes = facturas
        .filter((f) => f.saldo > 0)
        .map((f) => {
            const vencimiento = String(f.vencimiento || '').slice(0, 10);
            return {
                mes: f.mes,
                vencimiento,
                total: f.total,
                pagado: f.pagado,
                saldo: f.saldo,
                vencida: Boolean(vencimiento) && vencimiento < hoy
            };
        });

    return {
        nombre: primerNombre(cliente.nombre),
        plan: cliente.plan_nombre || null,
        pendientes,
        ultimosAbonos: abonos.slice(-ABONOS_A_MOSTRAR).reverse().map((a) => ({ fecha: a.fecha, monto: a.monto })),
        saldoPendiente: totales.saldoPendiente,
        saldoFavor: totales.saldoFavor,
        alDia: pendientes.length === 0
    };
}

module.exports = { nuevoToken, tokenValido, armarConsulta, primerNombre };
