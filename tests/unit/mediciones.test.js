const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../../src/domain/mediciones/mediciones');
const { MedicionService, ErrorMedicionServicio, DIAS_GUARDADOS } = require('../../src/services/mediciones/MedicionService');

describe('mediciones: contadores de las colas', () => {
    it('lee los bytes "subida/bajada" de una cola', () => {
        assert.deepEqual(m.bytesDeCola('405329901/10575056720'), { subida: 405329901, bajada: 10575056720 });
        assert.equal(m.bytesDeCola(''), null);
        assert.equal(m.bytesDeCola('10'), null);
        assert.equal(m.bytesDeCola('a/b'), null);
        assert.equal(m.bytesDeCola('-1/5'), null);
    });

    it('calcula los bytes entre dos lecturas y aguanta el reinicio del router', () => {
        assert.equal(m.diferenciaContador(1500, 1000), 500);
        assert.equal(m.diferenciaContador(300, 1000), 300);
        assert.equal(m.diferenciaContador(300, null), null);
        assert.equal(m.diferenciaContador(300, undefined), null);
    });

    it('acepta solo los rangos conocidos', () => {
        assert.equal(m.rangoValido('7d'), '7d');
        assert.equal(m.rangoValido('30d'), '30d');
        assert.equal(m.rangoValido('1y'), '24h');
        assert.equal(m.rangoValido(undefined), '24h');
        assert.equal(m.rangoValido('toString'), '24h');
    });
});

describe('mediciones: armar una fila por cliente', () => {
    const ahora = new Date('2026-12-18T12:05:00Z');
    const clientes = [
        { id: 1, ip: '172.100.1.3', pon: '0/1', onu_id: 3 },
        { id: 2, ip: '172.100.1.5', pon: null, onu_id: null },
        { id: 3, ip: null, pon: '0/2', onu_id: 1 },
        { id: 4, ip: '172.100.1.99', pon: null, onu_id: null }
    ];
    const snmp = {
        '0/1:3': { estado: '3', rx: '-22.45', temperatura: '45.2' },
        '0/2:1': { estado: '6', rx: '0.00', temperatura: '40' }
    };
    const colas = [
        { target: '172.100.1.3/32', bytes: '1000/30000000' },
        { target: '172.100.1.5/32', bytes: '200/400' }
    ];

    it('junta la señal de la ONU y el tráfico de la cola', () => {
        const anteriores = new Map([[1, { contador_subida: 400, contador_bajada: 0, medido_en: new Date('2026-12-18T12:00:00Z') }]]);
        const filas = m.armarMediciones({ clientes, snmp, colas, anteriores, ahora });
        assert.equal(filas.length, 3, 'el cliente 4 no tiene ni ONU ni cola');

        const [uno, dos, tres] = filas;
        assert.equal(uno.clienteId, 1);
        assert.equal(uno.rx, -22.45);
        assert.equal(uno.temperatura, 45.2);
        assert.equal(uno.enLinea, true);
        assert.equal(uno.bytesBajada, 30000000);
        assert.equal(uno.bytesSubida, 600);
        assert.equal(uno.bpsBajada, 800000, '30 MB en 300 s son 0.8 Mbps');
        assert.equal(uno.bpsSubida, 16);

        assert.equal(dos.rx, null);
        assert.equal(dos.contadorBajada, 400);
        assert.equal(dos.bytesBajada, null, 'sin lectura anterior no hay consumo');

        assert.equal(tres.enLinea, false);
        assert.equal(tres.rx, null, 'apagada no tiene señal real');
        assert.equal(tres.temperatura, null);
        assert.equal(tres.contadorBajada, null);
    });

    it('no calcula la velocidad si pasó mucho tiempo, pero sí el consumo', () => {
        const anteriores = new Map([[1, { contador_subida: 0, contador_bajada: 1000, medido_en: new Date('2026-12-18T10:00:00Z') }]]);
        const [uno] = m.armarMediciones({ clientes: clientes.slice(0, 1), snmp: null, colas, anteriores, ahora });
        assert.equal(uno.bytesBajada, 29999000);
        assert.equal(uno.bpsBajada, null);
        assert.equal(uno.enLinea, null);
    });

    it('funciona sin OLT ni MikroTik', () => {
        assert.deepEqual(m.armarMediciones({ clientes, snmp: null, colas: null, anteriores: new Map(), ahora }), []);
    });
});

describe('mediciones: series para las gráficas', () => {
    it('rellena los intervalos sin medición con null', () => {
        const desde = new Date('2026-12-18T10:00:00Z');
        const hasta = new Date('2026-12-18T10:20:00Z');
        const serie = m.prepararSerie([
            { desde: new Date('2026-12-18T10:00:00Z'), rx: '-22.456', bps_bajada: '2500000', bps_subida: '120000' },
            { desde: new Date('2026-12-18T10:15:00Z'), rx: null, bps_bajada: '0', bps_subida: null }
        ], { desde, hasta, segundosPorPunto: 300 });
        assert.equal(serie.length, 5);
        assert.deepEqual(serie[0], { fecha: '2026-12-18T10:00:00.000Z', rx: -22.46, bajadaMbps: 2.5, subidaMbps: 0.12 });
        assert.deepEqual(serie[1], { fecha: '2026-12-18T10:05:00.000Z', rx: null, bajadaMbps: null, subidaMbps: null });
        assert.equal(serie[3].bajadaMbps, 0);
        assert.equal(serie[3].subidaMbps, null);
    });

    it('suma el consumo por día en GB', () => {
        const consumo = m.prepararConsumo([
            { dia: '2026-12-17', bytes_bajada: '12500000000', bytes_subida: '500000000' },
            { dia: new Date('2026-12-18T00:00:00Z'), bytes_bajada: 2000000000, bytes_subida: null }
        ]);
        assert.deepEqual(consumo.dias, [
            { dia: '2026-12-17', bajadaGb: 12.5, subidaGb: 0.5 },
            { dia: '2026-12-18', bajadaGb: 2, subidaGb: 0 }
        ]);
        assert.deepEqual(consumo.total, { bajadaGb: 14.5, subidaGb: 0.5 });
    });
});

function crearServicio({ demo = false, olt = true, mk = true, falla = {} } = {}) {
    const guardadas = [];
    const contextos = [];
    const pedidos = [];
    let borrado = null;
    const repo = {
        clientesParaMedir: async () => [{ id: 1, ip: '172.100.1.3', pon: '0/1', onu_id: 3 }],
        ultimosContadores: async () => new Map([[1, { contador_subida: 0, contador_bajada: 0, medido_en: new Date('2026-12-18T12:00:00Z') }]]),
        guardar: async (filas) => { guardadas.push(...filas); },
        borrarAnteriores: async (dias) => { borrado = dias; return 3; },
        serie: async (...args) => { pedidos.push(['serie', ...args]); return [{ desde: new Date('2026-12-18T12:00:00Z'), rx: -20, bps_bajada: 1e6, bps_subida: 1e5 }]; },
        consumoPorDia: async () => [{ dia: '2026-12-18', bytes_bajada: 1e9, bytes_subida: 1e8 }],
        planDeCliente: async () => ({ velocidad_descarga: 15, velocidad_subida: 15 })
    };
    const oltService = {
        olt: { configurada: () => olt },
        leerOlt: async () => {
            if (falla.olt) throw new Error('sin OLT');
            return { snmp: { '0/1:3': { estado: '3', rx: '-21.5', temperatura: '44' } } };
        }
    };
    const mikrotik = {
        configurado: () => mk,
        leerTrafico: async () => {
            if (falla.mk) throw new Error('sin MikroTik');
            return [{ target: '172.100.1.3/32', bytes: '3000/7500000' }];
        }
    };
    const servicio = new MedicionService({
        medicionRepository: repo, oltService, mikrotik,
        enModoDemo: () => demo,
        ejecutarComo: (esDemo, fn) => { contextos.push(esDemo); return fn(); },
        ahora: () => new Date('2026-12-18T12:05:00Z')
    });
    return { servicio, guardadas, contextos, pedidos, borrado: () => borrado };
}

describe('servicio de mediciones', () => {
    it('guarda la señal y el tráfico siempre en la base real', async () => {
        const { servicio, guardadas, contextos } = crearServicio();
        assert.deepEqual(await servicio.medir(), { guardadas: 1 });
        assert.deepEqual(contextos, [false]);
        assert.equal(guardadas[0].rx, -21.5);
        assert.equal(guardadas[0].bpsBajada, 200000);
    });

    it('si un equipo falla, guarda lo que pudo leer del otro', async () => {
        const original = console.error;
        console.error = () => {};
        try {
            const sinOlt = crearServicio({ falla: { olt: true } });
            await sinOlt.servicio.medir();
            assert.equal(sinOlt.guardadas[0].rx, null);
            assert.equal(sinOlt.guardadas[0].bytesBajada, 7500000);

            const ninguno = crearServicio({ falla: { olt: true, mk: true } });
            assert.deepEqual(await ninguno.servicio.medir(), { guardadas: 0 });
            assert.equal(ninguno.guardadas.length, 0);
        } finally {
            console.error = original;
        }
    });

    it('no mide dos veces a la vez', async () => {
        const { servicio } = crearServicio();
        const [a, b] = await Promise.all([servicio.medir(), servicio.medir()]);
        assert.deepEqual([a.guardadas, b.guardadas].sort(), [0, 1]);
    });

    it('sin equipos configurados no arranca la medición', () => {
        const { servicio } = crearServicio({ olt: false, mk: false });
        assert.equal(servicio.configurado(), false);
        const detener = servicio.mantenerMidiendo(1000);
        assert.equal(typeof detener, 'function');
        detener();
        const conEquipos = crearServicio();
        conEquipos.servicio.mantenerMidiendo(60 * 60 * 1000)();
    });

    it(`borra las mediciones de más de ${DIAS_GUARDADOS} días`, async () => {
        const { servicio, borrado } = crearServicio();
        assert.equal(await servicio.borrarAntiguas(), 3);
        assert.equal(borrado(), DIAS_GUARDADOS);
    });

    it('arma los datos de las gráficas del rango pedido', async () => {
        const { servicio, pedidos } = crearServicio();
        const datos = await servicio.graficas(1, '7d');
        assert.equal(datos.rango, '7d');
        assert.equal(datos.hayDatos, true);
        assert.equal(datos.segundosPorPunto, 3600);
        assert.equal(datos.serie.length, 169);
        assert.deepEqual(datos.plan, { bajadaMbps: 15, subidaMbps: 15 });
        assert.deepEqual(datos.consumo.total, { bajadaGb: 1, subidaGb: 0.1 });
        assert.equal(pedidos[0][2].toISOString(), '2026-12-11T12:05:00.000Z');
        assert.equal((await servicio.graficas(1, 'cualquiera')).rango, '24h');
    });

    it('la cuenta demo no ve gráficas', async () => {
        const { servicio } = crearServicio({ demo: true });
        await assert.rejects(servicio.graficas(1, '24h'), (e) => e instanceof ErrorMedicionServicio && e.estado === 403);
    });
});
