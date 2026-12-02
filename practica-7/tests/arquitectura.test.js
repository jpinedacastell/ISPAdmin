// Ejecutar: node --test practica-7/tests/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { BaseDatosEnMemoria } = require('../compartido/baseDatosEnMemoria');
const { WhatsAppFalso } = require('../compartido/whatsAppFalso');
const antes = require('../antes/registrarPago');
const despues = require('../despues/registrarPago');
const { crearCache } = require('../despues/cacheConTTL');
const { crearSuscriptores } = require('../despues/worker');
const { procesarPendientes, publicar, ESTADO, MAX_INTENTOS } = require('../despues/colaEventos');
const { nivelDeRiesgo } = require('../despues/suscriptores/recalcularRiesgo');

const usuario = { id: 1 };
const tablas = () => ({
    clientes: [{ id: 1, telefono: '+504 9900-0001' }],
    facturas: [{ id: 1, cliente_id: 1, monto: 500, estado: 'pendiente', fecha_vencimiento: '2099-01-01' }]
});

function preparar({ whatsapp = new WhatsAppFalso({ latencia: 1 }) } = {}) {
    const db = new BaseDatosEnMemoria({ tablas: tablas(), retardos: { consulta: 0, resumen: 0 } });
    const cacheConfig = crearCache({ ttlMs: 60000, cargar: () => db.leerConfiguracion() });
    const cacheResumen = crearCache({ ttlMs: 60000, cargar: () => db.calcularResumen() });
    return { db, whatsapp, cacheResumen, suscriptores: crearSuscriptores({ db, whatsapp, cacheConfig, cacheResumen }) };
}

describe('Antes: todo dentro de la petición', () => {
    it('si WhatsApp falla, el pago se pierde', async () => {
        const { db, whatsapp } = preparar({ whatsapp: new WhatsAppFalso({ latencia: 1, disponible: false }) });
        await assert.rejects(antes.registrarPago({ db, whatsapp, facturaId: 1, monto: 500, usuario }));
        assert.equal(db.tablas.facturas[0].estado, 'pendiente');
        assert.equal(db.tablas.movimientos.length, 0);
    });
});

describe('Después: eventos y cola', () => {
    it('la respuesta no espera a WhatsApp', async () => {
        const { db } = preparar({ whatsapp: new WhatsAppFalso({ latencia: 500 }) });
        const inicio = performance.now();
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        assert.ok(performance.now() - inicio < 100);
    });

    it('el pago y su evento se guardan juntos', async () => {
        const { db } = preparar();
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        assert.equal(db.tablas.facturas[0].estado, 'pagada');
        assert.equal(db.tablas.eventos.length, 1);
        assert.equal(db.tablas.eventos[0].estado, ESTADO.PENDIENTE);
    });

    it('si la transacción falla, tampoco queda el evento', async () => {
        const { db } = preparar();
        await assert.rejects(db.transaccion(async (tx) => {
            publicar(tx, { tipo: 'pago.registrado', datos: {} });
            throw new Error('falla después de publicar');
        }));
        assert.equal(db.tablas.eventos.length, 0);
    });

    it('si WhatsApp falla, el pago queda y el recibo se envía al reintentar', async () => {
        const { db, whatsapp, suscriptores } = preparar({ whatsapp: new WhatsAppFalso({ latencia: 1, disponible: false }) });
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        await procesarPendientes(db, suscriptores);
        assert.equal(db.tablas.facturas[0].estado, 'pagada');
        assert.equal(db.tablas.eventos[0].intentos, 1);

        whatsapp.disponible = true;
        await procesarPendientes(db, suscriptores);
        assert.equal(db.tablas.eventos[0].estado, ESTADO.PROCESADO);
        assert.equal(whatsapp.enviados.length, 1);
    });

    it('un reintento no repite a los suscriptores que ya funcionaron', async () => {
        const { db, suscriptores } = preparar({ whatsapp: new WhatsAppFalso({ latencia: 1, disponible: false }) });
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        await procesarPendientes(db, suscriptores);
        await procesarPendientes(db, suscriptores);
        const riesgo = db.tablas.eventos_procesados.filter((p) => p.suscriptor === 'recalcular-riesgo');
        assert.equal(riesgo.length, 1);
    });

    it(`después de ${MAX_INTENTOS} intentos el evento queda como fallido`, async () => {
        const { db, suscriptores } = preparar({ whatsapp: new WhatsAppFalso({ latencia: 1, disponible: false }) });
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        for (let i = 0; i < MAX_INTENTOS + 2; i++) await procesarPendientes(db, suscriptores);
        assert.equal(db.tablas.eventos[0].estado, ESTADO.FALLIDO);
        assert.equal(db.tablas.eventos[0].intentos, MAX_INTENTOS);
    });
});

describe('Escalabilidad: caché', () => {
    it('muchas lecturas hacen una sola consulta mientras no venza', async () => {
        let cargas = 0;
        const cache = crearCache({ ttlMs: 1000, cargar: async () => ++cargas });
        for (let i = 0; i < 50; i++) await cache.obtener();
        assert.equal(cargas, 1);
    });

    it('vuelve a cargar cuando vence el tiempo', async () => {
        let ahora = 0, cargas = 0;
        const cache = crearCache({ ttlMs: 1000, cargar: async () => ++cargas, reloj: () => ahora });
        await cache.obtener();
        ahora = 1500;
        await cache.obtener();
        assert.equal(cargas, 2);
    });

    it('un pago invalida el resumen del dashboard', async () => {
        const { db, cacheResumen, suscriptores } = preparar();
        assert.equal((await cacheResumen.obtener()).ingresos, 0);
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        await procesarPendientes(db, suscriptores);
        assert.equal((await cacheResumen.obtener()).ingresos, 500);
    });
});

describe('Riesgo de morosidad', () => {
    it('clasifica según la tasa de atraso', () => {
        assert.equal(nivelDeRiesgo(0.1), 'bajo');
        assert.equal(nivelDeRiesgo(0.5), 'medio');
        assert.equal(nivelDeRiesgo(0.9), 'alto');
    });
});
