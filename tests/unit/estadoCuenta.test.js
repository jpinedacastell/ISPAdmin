const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { armarEstadoCuenta } = require('../../src/domain/clientes/estadoCuenta');

const FACTURAS = [
    { id: 3, numero_factura: 'R-3', mes_facturado: '2026-12-01', fecha_vencimiento: '2026-12-20', monto: '600.00', descuento_monto: '0.00', monto_pagado: '0.00', credito_aplicado: '0.00', estado: 'pendiente' },
    { id: 1, numero_factura: 'R-1', mes_facturado: '2026-10-01', fecha_vencimiento: '2026-10-20', monto: '600.00', descuento_monto: '0.00', monto_pagado: '600.00', credito_aplicado: '0.00', estado: 'pagada' },
    { id: 2, numero_factura: 'R-2', mes_facturado: '2026-11-01', fecha_vencimiento: '2026-11-20', monto: '600.00', descuento_monto: '60.00', monto_pagado: '200.00', credito_aplicado: '40.00', estado: 'vencida' }
];
const PAGOS = [
    { factura_id: 2, numero_factura: 'R-2', monto: '200.00', fecha: new Date('2026-12-02T15:00:00Z') },
    { factura_id: 1, numero_factura: 'R-1', monto: '600.00', fecha: new Date('2026-10-05T15:00:00Z') }
];

describe('estado de cuenta del cliente', () => {
    const estado = armarEstadoCuenta({ facturas: FACTURAS, pagos: PAGOS, saldoFavor: '25.50' });

    it('ordena las facturas por mes y calcula total, pagado y saldo de cada una', () => {
        assert.deepEqual(estado.facturas.map((f) => [f.numero, f.mes, f.total, f.pagado, f.saldo]), [
            ['R-1', '2026-10', 600, 600, 0],
            ['R-2', '2026-11', 540, 240, 300],
            ['R-3', '2026-12', 600, 0, 600]
        ]);
    });

    it('marca como pago parcial la factura sin pagar que ya tiene abonos', () => {
        assert.deepEqual(estado.facturas.map((f) => f.estado), ['pagada', 'pago_parcial', 'pendiente']);
    });

    it('lista los abonos del más antiguo al más reciente', () => {
        assert.deepEqual(estado.abonos.map((a) => [a.factura, a.monto]), [['R-1', 600], ['R-2', 200]]);
    });

    it('suma lo facturado, lo pagado y lo que falta por pagar', () => {
        assert.deepEqual(estado.totales, {
            facturado: 1740,
            pagado: 800,
            saldoPendiente: 900,
            facturasPendientes: 2,
            saldoFavor: 25.5
        });
    });

    it('un cliente sin facturas queda en cero', () => {
        assert.deepEqual(armarEstadoCuenta({ facturas: [], pagos: [] }).totales, {
            facturado: 0, pagado: 0, saldoPendiente: 0, facturasPendientes: 0, saldoFavor: 0
        });
    });
});
