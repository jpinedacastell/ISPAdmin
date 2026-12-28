const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { leerEnlaceMbps, LIMITES, CONFIG_POR_DEFECTO } = require('../../src/domain/configuracion/configuracionSistema');
const { ConfiguracionRepository } = require('../../src/repositories/ConfiguracionRepository');
const { ConfiguracionService } = require('../../src/services/configuracion/ConfiguracionService');

describe('capacidad del enlace a internet', () => {
    it('acepta un número entero de Mbps o vacío', () => {
        assert.deepEqual(leerEnlaceMbps('500'), { mbps: 500, error: null });
        assert.deepEqual(leerEnlaceMbps(' 1000 '), { mbps: 1000, error: null });
        assert.deepEqual(leerEnlaceMbps(''), { mbps: null, error: null });
        assert.deepEqual(leerEnlaceMbps(undefined), { mbps: null, error: null });
        for (const malo of ['0', '-5', '10.5', 'abc', String(LIMITES.ENLACE_MBPS_MAX + 1)]) {
            assert.match(leerEnlaceMbps(malo).error, /entre 1 y/, malo);
        }
        assert.equal(CONFIG_POR_DEFECTO.enlaceMbps, null);
    });

    it('el repositorio la lee y la guarda (antes de la migración queda vacía)', async () => {
        const sinColumna = new ConfiguracionRepository({ query: async () => [[{ nombre_sistema: 'ISP' }]] });
        assert.equal((await sinColumna.obtenerSistema()).enlaceMbps, null);
        const conValor = new ConfiguracionRepository({ query: async () => [[{ nombre_sistema: 'ISP', enlace_mbps: 300 }]] });
        assert.equal((await conValor.obtenerSistema()).enlaceMbps, 300);
        const consultas = [];
        await new ConfiguracionRepository({ query: async (...a) => { consultas.push(a); return [{}]; } }).guardarEnlace(500);
        assert.deepEqual(consultas[0][1], [500, 1]);
    });

    it('al guardar se borra la caché', async () => {
        let enlace = null;
        const servicio = new ConfiguracionService({
            configuracionRepository: {
                obtenerSistema: async () => ({ enlaceMbps: enlace }),
                guardarEnlace: async (valor) => { enlace = valor; }
            }
        });
        assert.equal((await servicio.obtener()).enlaceMbps, null);
        await servicio.guardarEnlace(200);
        assert.equal((await servicio.obtener()).enlaceMbps, 200);
    });
});
