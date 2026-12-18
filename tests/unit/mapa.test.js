const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { leerUbicacion, estadoEnMapa, armarMapa } = require('../../src/domain/clientes/ubicacion');
const { MapaService, ErrorUbicacion } = require('../../src/services/mapa/MapaService');

describe('leerUbicacion', () => {
    it('acepta coordenadas de texto y las redondea a 6 decimales', () => {
        assert.deepEqual(leerUbicacion('15.41531234', '-88.1525'), { latitud: 15.415312, longitud: -88.1525 });
        assert.deepEqual(leerUbicacion(15.4, -88.1), { latitud: 15.4, longitud: -88.1 });
    });

    it('las dos vacías sirven para quitar la ubicación', () => {
        assert.deepEqual(leerUbicacion('', ''), { latitud: null, longitud: null });
        assert.deepEqual(leerUbicacion(null, undefined), { latitud: null, longitud: null });
    });

    it('rechaza una sola coordenada, texto o valores fuera de rango', () => {
        assert.match(leerUbicacion('15.4', '').error, /Faltan/);
        assert.match(leerUbicacion('abc', '-88').error, /latitud/);
        assert.match(leerUbicacion('91', '-88').error, /latitud/);
        assert.match(leerUbicacion('15', '-181').error, /longitud/);
        assert.match(leerUbicacion('15', 'Infinity').error, /longitud/);
    });
});

describe('estado de cada cliente en el mapa', () => {
    it('sin plan activo va en gris aunque deba', () => {
        assert.equal(estadoEnMapa({ plan_activo: 0, facturas_vencidas: 3, facturas_pendientes: 0 }), 'inactivo');
        assert.equal(estadoEnMapa({ plan_activo: null, facturas_vencidas: 0, facturas_pendientes: 0 }), 'inactivo');
    });

    it('las vencidas pesan más que las pendientes', () => {
        assert.equal(estadoEnMapa({ plan_activo: 1, facturas_vencidas: '1', facturas_pendientes: '1' }), 'vencida');
        assert.equal(estadoEnMapa({ plan_activo: 1, facturas_vencidas: 0, facturas_pendientes: 2 }), 'pendiente');
        assert.equal(estadoEnMapa({ plan_activo: 1, facturas_vencidas: 0, facturas_pendientes: 0 }), 'al_dia');
    });

    it('separa a los ubicados de los que no tienen coordenadas y cuenta por color', () => {
        const fila = (datos) => ({ nombre: 'Ana', apellido: 'Paz', plan_nombre: 'Plus', plan_activo: 1, facturas_vencidas: 0, facturas_pendientes: 0, saldo_pendiente: '0.00', latitud: null, longitud: null, ...datos });
        const r = armarMapa([
            fila({ id: 1, latitud: '15.415300', longitud: '-88.152500' }),
            fila({ id: 2, latitud: '15.42', longitud: '-88.15', facturas_vencidas: 2, saldo_pendiente: '1000.00' }),
            fila({ id: 3 })
        ]);
        assert.deepEqual(r.ubicados.map((c) => [c.id, c.estado, c.latitud]), [[1, 'al_dia', 15.4153], [2, 'vencida', 15.42]]);
        assert.equal(r.ubicados[1].saldo, 1000);
        assert.deepEqual(r.sinUbicacion.map((c) => c.id), [3]);
        assert.deepEqual(r.conteo, { al_dia: 1, pendiente: 0, vencida: 1, inactivo: 0 });
        assert.equal(r.ubicados[0].nombre, 'Ana Paz');
    });
});

describe('MapaService', () => {
    const crear = (guardar = async () => true) => new MapaService({
        mapaRepository: { clientesParaMapa: async () => [], guardarUbicacion: guardar }
    });

    it('guarda la ubicación ya validada', async () => {
        let recibido;
        const r = await crear(async (...args) => { recibido = args; return true; }).guardarUbicacion(5, '15.5', '-88.2');
        assert.deepEqual(r, { latitud: 15.5, longitud: -88.2 });
        assert.deepEqual(recibido, [5, 15.5, -88.2]);
    });

    it('no llega a la base con datos malos', async () => {
        const servicio = crear(async () => { throw new Error('no debía guardar'); });
        await assert.rejects(servicio.guardarUbicacion(5, 'x', '1'), (e) => e instanceof ErrorUbicacion && e.estado === 400);
    });

    it('avisa si el cliente no existe', async () => {
        await assert.rejects(crear(async () => false).guardarUbicacion(99, '15', '-88'), (e) => e.estado === 404);
    });

    it('manda el centro por defecto y los colores', async () => {
        const datos = await crear().datosDelMapa();
        assert.equal(datos.centro.latitud, 15.4153);
        assert.equal(datos.estados.vencida.color, '#dc3545');
    });
});
