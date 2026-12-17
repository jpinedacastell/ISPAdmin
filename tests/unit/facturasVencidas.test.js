const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};
simular('../../src/config/database', { query: async () => [{ affectedRows: 0 }] });

const facturacionService = require('../../src/services/facturacionService');

describe('facturas vencidas', () => {
    it('usa la fecha de Honduras aunque en UTC ya sea el día siguiente', () => {
        // 03:00 UTC del 18 son las 21:00 del 17 en Tegucigalpa
        assert.equal(facturacionService.hoyEnHonduras(new Date('2026-12-18T03:00:00Z')), '2026-12-17');
        assert.equal(facturacionService.hoyEnHonduras(new Date('2026-12-18T07:00:00Z')), '2026-12-18');
    });

    it('vence las pendientes con fecha pasada y reabre las que tienen prórroga', async () => {
        const consultas = [];
        const conexion = {
            query: async (sql, valores) => {
                consultas.push({ sql: sql.replace(/\s+/g, ' ').trim(), valores });
                return [{ affectedRows: consultas.length === 1 ? 3 : 1 }];
            }
        };

        const resultado = await facturacionService.actualizarFacturasVencidas(conexion, '2026-12-17');

        assert.deepEqual(resultado, { vencidas: 3, reabiertas: 1 });
        assert.match(consultas[0].sql, /SET estado = 'vencida' WHERE estado = 'pendiente' AND fecha_vencimiento < \?/);
        assert.match(consultas[1].sql, /SET estado = 'pendiente' WHERE estado = 'vencida' AND fecha_vencimiento >= \?/);
        assert.deepEqual(consultas.map((c) => c.valores), [['2026-12-17'], ['2026-12-17']]);
    });
});
