const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { FacturaRepository } = require('../../src/repositories/FacturaRepository');
const { MovimientoFinancieroRepository } = require('../../src/repositories/MovimientoFinancieroRepository');
const { FacturacionService } = require('../../src/services/facturacion/FacturacionService');

// Base en memoria: responde solo las consultas que usa el cobro de facturas
function crearBase(facturas) {
    const filas = new Map(facturas.map((f) => [f.id, { monto_pagado: 0, pago_recibido: 0, credito_aplicado: 0, abono_siguiente: 0, descuento_monto: 0, ...f }]));
    const movimientos = [];
    const sql = (texto) => texto.replace(/\s+/g, ' ').trim();

    const conexion = {
        async query(texto, valores = []) {
            const q = sql(texto);
            if (q.startsWith('SELECT COLUMN_NAME')) {
                return [valores[0].map((COLUMN_NAME) => ({ COLUMN_NAME }))];
            }
            if (q.startsWith('SELECT * FROM facturas WHERE id = ?')) {
                const fila = filas.get(Number(valores[0]));
                return [fila ? [{ ...fila }] : []];
            }
            if (q.includes('AS saldo_favor')) {
                const propias = [...filas.values()].filter((f) => f.cliente_id === valores[0]);
                const saldo = propias.reduce((s, f) => s + f.abono_siguiente - f.credito_aplicado, 0);
                return [[{ saldo_favor: Math.max(saldo, 0) }]];
            }
            if (q.startsWith('SELECT * FROM facturas WHERE cliente_id = ?')) {
                const [clienteId, excluir] = valores;
                const pendientes = [...filas.values()]
                    .filter((f) => f.cliente_id === clienteId && f.id !== excluir && ['pendiente', 'vencida'].includes(f.estado))
                    .sort((a, b) => a.mes_facturado.localeCompare(b.mes_facturado));
                return [pendientes.map((f) => ({ ...f }))];
            }
            if (q.startsWith('UPDATE facturas SET monto_pagado = ?')) {
                const [montoPagado, pagoRecibido, abonoSiguiente, estado, , metodoPago, id] = valores;
                Object.assign(filas.get(Number(id)), { monto_pagado: montoPagado, pago_recibido: pagoRecibido, abono_siguiente: abonoSiguiente, estado, metodo_pago: metodoPago });
                return [{ affectedRows: 1 }];
            }
            if (q.startsWith('UPDATE facturas SET credito_aplicado = ?')) {
                const [creditoAplicado, estado, , , id] = valores;
                Object.assign(filas.get(Number(id)), { credito_aplicado: creditoAplicado, estado });
                return [{ affectedRows: 1 }];
            }
            if (q.startsWith('INSERT INTO movimientos_financieros')) {
                movimientos.push({ monto: valores[1], descripcion: valores[2], facturaId: valores[4], fecha: new Date(), id: movimientos.length + 1 });
                return [{ insertId: movimientos.length }];
            }
            if (/^SELECT id, monto, fecha, usuario_nombre(, comprobante_archivo)? FROM movimientos_financieros/.test(q)) {
                return [movimientos.filter((m) => Number(m.facturaId) === Number(valores[0])).map((m) => ({ id: m.id, monto: String(m.monto), fecha: m.fecha, usuario_nombre: 'Admin' }))];
            }
            if (q.startsWith('UPDATE facturas SET fecha_vencimiento = ?, prorroga = ?')) {
                Object.assign(filas.get(Number(valores[2])), { fecha_vencimiento: valores[0], prorroga: valores[1] });
                return [{ affectedRows: 1 }];
            }
            throw new Error(`Consulta no simulada: ${q.slice(0, 80)}`);
        }
    };
    return { conexion, filas, movimientos };
}

function crearServicio(base) {
    const facturaRepository = new FacturaRepository(base.conexion);
    const movimientoRepository = new MovimientoFinancieroRepository(base.conexion);
    return new FacturacionService({
        facturaRepository,
        movimientoRepository,
        enTransaccion: (trabajo) => trabajo({ facturas: facturaRepository, movimientos: movimientoRepository })
    });
}

const USUARIO = { id: 1, nombre: 'Admin' };

describe('cobro de facturas con abonos', () => {
    let base;
    let servicio;

    beforeEach(() => {
        base = crearBase([
            { id: 1, cliente_id: 30, monto: 600, estado: 'vencida', mes_facturado: '2026-10-01', numero_factura: 'R-1' },
            { id: 2, cliente_id: 30, monto: 600, estado: 'pendiente', mes_facturado: '2026-11-01', numero_factura: 'R-2' },
            { id: 3, cliente_id: 30, monto: 600, estado: 'pendiente', mes_facturado: '2026-12-01', numero_factura: 'R-3' }
        ]);
        servicio = crearServicio(base);
    });

    it('un abono menor al total deja la factura con saldo y sin cambiar su estado', async () => {
        const { data } = await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 500 });

        assert.equal(data.saldo_pendiente, 100);
        assert.equal(data.estado, 'vencida');
        assert.equal(base.filas.get(1).monto_pagado, 500);
        assert.equal(base.movimientos[0].descripcion, 'Pago de factura #1');
    });

    it('el segundo abono completa el pago y la factura queda pagada', async () => {
        await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 300 });
        const { data } = await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 300 });

        assert.equal(data.saldo_pendiente, 0);
        assert.equal(base.filas.get(1).estado, 'pagada');
        assert.equal(base.filas.get(1).pago_recibido, 600);
    });

    it('el excedente queda a favor y paga las facturas siguientes de la más antigua a la más nueva', async () => {
        const { data, message } = await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 1500 });

        assert.equal(data.abono_generado, 900);
        assert.match(message, /abono de L 900\.00/);
        assert.deepEqual(data.facturas_abonadas.map((f) => [f.factura_id, f.monto_aplicado, f.pagada]), [[2, 600, true], [3, 300, false]]);
        assert.equal(base.filas.get(2).estado, 'pagada');
        assert.equal(base.filas.get(3).credito_aplicado, 300);
        assert.match(base.movimientos[0].descripcion, /con L 900\.00 de abono a favor/);
    });

    it('rechaza un monto de cero', async () => {
        await assert.rejects(servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 0 }), /mayor a cero/);
    });

    it('rechaza una factura que no existe', async () => {
        await assert.rejects(servicio.registrarPagoFactura(99, USUARIO, { monto_recibido: 100 }), /no encontrada/);
    });

    it('el historial devuelve cada abono con su monto como número', async () => {
        await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 300 });
        await servicio.registrarPagoFactura(1, USUARIO, { monto_recibido: 300 });

        const pagos = await servicio.obtenerPagosFactura(1);
        assert.deepEqual(pagos.map((p) => p.monto), [300, 300]);
    });
});
