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

describe('mediciones: resumen de las gráficas', () => {
    it('saca promedio, mínimo y máximo sin contar los huecos', () => {
        assert.deepEqual(m.estadisticas([1, null, 2, 6]), { promedio: 3, minimo: 1, maximo: 6 });
        assert.equal(m.estadisticas([null, null]), null);
        assert.equal(m.estadisticas([]), null);
    });

    it('resume la señal, la velocidad y el consumo por día', () => {
        const serie = [
            { fecha: 'a', rx: -24, bajadaMbps: 2, subidaMbps: 0.2 },
            { fecha: 'b', rx: null, bajadaMbps: null, subidaMbps: null },
            { fecha: 'c', rx: -25, bajadaMbps: 6, subidaMbps: 0.4 }
        ];
        const consumo = m.prepararConsumo([
            { dia: '2026-12-26', bytes_bajada: 4e9, bytes_subida: 2e8 },
            { dia: '2026-12-27', bytes_bajada: 7e9, bytes_subida: 4e8 }
        ]);
        const r = m.resumirGraficas(serie, consumo);
        assert.deepEqual(r.senal, { promedio: -24.5, minimo: -25, maximo: -24 });
        assert.deepEqual(r.bajada, { promedio: 4, minimo: 2, maximo: 6 });
        assert.deepEqual(r.subida, { promedio: 0.3, minimo: 0.2, maximo: 0.4 });
        assert.deepEqual(r.consumoDiario, { bajadaGb: 43.2, subidaGb: 3.24 }, '4 Mbps de promedio son 43.2 GB al día');
    });

    it('sin datos el resumen queda vacío', () => {
        const r = m.resumirGraficas([{ fecha: 'a', rx: null, bajadaMbps: null, subidaMbps: null }], m.prepararConsumo([]));
        assert.deepEqual(r, { senal: null, bajada: null, subida: null, consumoDiario: null });
    });
});

describe('mediciones: disponibilidad de la ONU', () => {
    const muestra = (hora, enLinea) => ({ medido_en: new Date(`2026-12-27T${hora}:00Z`), en_linea: enLinea });

    it('calcula el porcentaje y las caídas, la más nueva primero', () => {
        const r = m.calcularDisponibilidad([
            muestra('10:00', 1), muestra('10:05', 0), muestra('10:10', 0), muestra('10:15', 1),
            muestra('10:20', 1), muestra('10:25', 0), muestra('10:30', 1), muestra('10:35', 1)
        ]);
        assert.equal(r.porcentaje, 62.5);
        assert.equal(r.medidas, 8);
        assert.equal(r.minutosApagada, 15);
        assert.deepEqual(r.caidas, [
            { desde: '2026-12-27T10:25:00.000Z', hasta: '2026-12-27T10:30:00.000Z', minutos: 5 },
            { desde: '2026-12-27T10:05:00.000Z', hasta: '2026-12-27T10:15:00.000Z', minutos: 10 }
        ]);
    });

    it('marca la caída que sigue abierta', () => {
        const r = m.calcularDisponibilidad([muestra('10:00', 1), muestra('10:05', 0), muestra('10:10', 0)]);
        assert.deepEqual(r.caidas, [{ desde: '2026-12-27T10:05:00.000Z', hasta: null, minutos: 10 }]);
        assert.equal(r.porcentaje, 33.3);
    });

    it('sin mediciones no hay porcentaje', () => {
        assert.deepEqual(m.calcularDisponibilidad([]), { porcentaje: null, medidas: 0, minutosApagada: 0, caidas: [] });
        assert.equal(m.calcularDisponibilidad([muestra('10:00', true)]).porcentaje, 100);
    });

    it('el mes empieza a la medianoche de Honduras', () => {
        assert.equal(m.inicioDelMes(new Date('2026-12-28T15:00:00Z')).toISOString(), '2026-12-01T06:00:00.000Z');
        // El 1 de enero a las 3 a. m. UTC todavía es 31 de diciembre en Honduras
        assert.equal(m.inicioDelMes(new Date('2027-01-01T03:00:00Z')).toISOString(), '2026-12-01T06:00:00.000Z');
        assert.equal(m.inicioDelMes(new Date('2027-01-01T07:00:00Z')).toISOString(), '2027-01-01T06:00:00.000Z');
    });
});

describe('mediciones: tráfico total de la red', () => {
    const rango = { desde: new Date('2026-12-27T10:00:00Z'), hasta: new Date('2026-12-27T10:10:00Z'), segundosPorPunto: 300 };
    const puntos = [
        { desde: new Date('2026-12-27T10:00:00Z'), bps_bajada: 20e6, bps_subida: 2e6, pico_bajada: 20e6 },
        { desde: new Date('2026-12-27T10:10:00Z'), bps_bajada: 40e6, bps_subida: 4e6, pico_bajada: 45e6 }
    ];

    it('arma la serie, el pico y el uso del enlace', () => {
        const r = m.prepararRed(puntos, rango, 50);
        assert.equal(r.serie.length, 3);
        assert.deepEqual(r.serie[1], { fecha: '2026-12-27T10:05:00.000Z', bajadaMbps: null, subidaMbps: null, picoBajadaMbps: null });
        assert.deepEqual(r.resumen, {
            picoMbps: 45, picoFecha: '2026-12-27T10:10:00.000Z',
            promedioBajadaMbps: 30, promedioSubidaMbps: 3, usoPico: 90
        });
    });

    it('sin capacidad no calcula el uso y sin datos no hay resumen', () => {
        assert.equal(m.prepararRed(puntos, rango, null).resumen.usoPico, null);
        assert.equal(m.prepararRed([], rango, 50).resumen, null);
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
        planDeCliente: async () => ({ velocidad_descarga: 15, velocidad_subida: 15 }),
        estadosOnu: async (id, desde) => { pedidos.push(['estados', desde]); return [{ medido_en: new Date('2026-12-18T12:00:00Z'), en_linea: 1 }]; },
        traficoRed: async () => [{ desde: new Date('2026-12-18T12:00:00Z'), bps_bajada: 3e7, bps_subida: 3e6, pico_bajada: 4e7 }],
        clientesEnUltimaMedicion: async () => 18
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
        capacidadEnlace: async () => 100,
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
        assert.deepEqual(datos.resumen.consumoDiario, { bajadaGb: 10.8, subidaGb: 1.08 });
        assert.equal(datos.resumen.senal.promedio, -20);
        assert.equal(pedidos[0][2].toISOString(), '2026-12-11T12:05:00.000Z');
        assert.equal(datos.disponibilidad.rango.porcentaje, 100);
        assert.equal(datos.disponibilidad.mes.desde, '2026-12-01T06:00:00.000Z');
        assert.ok(pedidos.some((p) => p[0] === 'estados' && p[1].toISOString() === '2026-12-01T06:00:00.000Z'));
        assert.equal((await servicio.graficas(1, 'cualquiera')).rango, '24h');
    });

    it('da el tráfico total de la red con la capacidad del enlace', async () => {
        const { servicio } = crearServicio();
        const r = await servicio.red('24h');
        assert.equal(r.hayDatos, true);
        assert.equal(r.capacidadMbps, 100);
        assert.equal(r.clientes, 18);
        assert.equal(r.resumen.picoMbps, 40);
        assert.equal(r.resumen.usoPico, 40);
        assert.equal(r.serie.length, 289);
        await assert.rejects(crearServicio({ demo: true }).servicio.red('24h'), (e) => e.estado === 403);
    });

    it('la cuenta demo no ve gráficas', async () => {
        const { servicio } = crearServicio({ demo: true });
        await assert.rejects(servicio.graficas(1, '24h'), (e) => e instanceof ErrorMedicionServicio && e.estado === 403);
    });
});
