const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    atrasoALaFecha, construirCaracteristicas, etiquetaAtrasoGrave, aVector, NOMBRES_CARACTERISTICAS
} = require('../../src/domain/riesgo/caracteristicas');
const { probabilidad, nivelDeRiesgo, predecirRiesgo, NIVEL } = require('../../src/domain/riesgo/modeloRiesgo');
const { RiesgoService } = require('../../src/services/riesgo/RiesgoService');
const modeloEntrenado = require('../../src/domain/riesgo/modelo-entrenado.json');

const factura = (mes, vence, pago = null) => ({ mesFacturado: mes, fechaVencimiento: vence, fechaPago: pago });
const actual = (mes) => ({ mesFacturado: mes, diaVencimiento: 21, precioPlan: 500, descuento: 0 });

describe('atrasoALaFecha', () => {
    const f = factura('2026-01-01', '2026-01-21', '2026-03-02');

    it('si ya se pagó, usa la fecha de pago', () => {
        assert.equal(atrasoALaFecha(f, '2026-04-01'), 40);
    });

    it('si a esa fecha no se había pagado, cuenta hasta la fecha de referencia', () => {
        assert.equal(atrasoALaFecha(f, '2026-02-01'), 11);
    });

    it('si todavía no vencía, devuelve null', () => {
        assert.equal(atrasoALaFecha(f, '2026-01-10'), null);
    });
});

describe('etiquetaAtrasoGrave', () => {
    it('es 1 si se pagó con más de 30 días de atraso', () => {
        assert.equal(etiquetaAtrasoGrave(factura('2026-01-01', '2026-01-21', '2026-03-02'), '2026-11-30'), 1);
    });

    it('es 0 si se pagó dentro de los 30 días', () => {
        assert.equal(etiquetaAtrasoGrave(factura('2026-01-01', '2026-01-21', '2026-02-05'), '2026-11-30'), 0);
    });

    it('es 1 si sigue pendiente y ya pasó de 30 días', () => {
        assert.equal(etiquetaAtrasoGrave(factura('2026-09-01', '2026-09-21'), '2026-11-30'), 1);
    });

    it('es null si sigue pendiente pero todavía no se puede saber', () => {
        assert.equal(etiquetaAtrasoGrave(factura('2026-11-01', '2026-11-21'), '2026-11-30'), null);
    });
});

describe('construirCaracteristicas', () => {
    it('un cliente nuevo no tiene historial', () => {
        const x = construirCaracteristicas([], actual('2026-05-01'));
        assert.equal(x.sin_historial, 1);
        assert.equal(x.facturas_previas, 0);
        assert.equal(x.tasa_grave_previa, 0);
        assert.equal(x.antiguedad_meses, 0);
    });

    it('no usa lo que todavía no se sabía en la fecha de referencia', () => {
        // La factura de marzo se pagó tarde en mayo, pero al 1 de abril solo tenía 11 días vencida
        const historial = [factura('2026-03-01', '2026-03-21', '2026-05-15')];
        const x = construirCaracteristicas(historial, actual('2026-04-01'));
        assert.equal(x.tasa_grave_previa, 0, 'todavía no se sabía si sería grave');
        assert.equal(x.pendientes_vencidas, 1);
        assert.equal(x.prom_dias_atraso_previo, 11);
    });

    it('ignora facturas del mismo mes o posteriores', () => {
        const historial = [factura('2026-03-01', '2026-03-21', '2026-03-20'), factura('2026-04-01', '2026-04-21')];
        assert.equal(construirCaracteristicas(historial, actual('2026-04-01')).facturas_previas, 1);
    });

    it('calcula la tasa de atrasos graves conocidos y la antigüedad', () => {
        const historial = [
            factura('2026-01-01', '2026-01-21', '2026-03-10'), // grave
            factura('2026-02-01', '2026-02-21', '2026-02-20'), // a tiempo
            factura('2026-03-01', '2026-03-21', '2026-03-25')  // 4 días
        ];
        const x = construirCaracteristicas(historial, { ...actual('2026-06-01'), descuento: 50 });
        assert.equal(x.tasa_grave_previa, 1 / 3);
        assert.equal(x.antiguedad_meses, 5);
        assert.equal(x.tiene_descuento, 1);
        assert.equal(aVector(x).length, NOMBRES_CARACTERISTICAS.length);
    });
});

describe('modeloRiesgo', () => {
    const modelo = {
        caracteristicas: [...NOMBRES_CARACTERISTICAS],
        medias: NOMBRES_CARACTERISTICAS.map(() => 0),
        desviaciones: NOMBRES_CARACTERISTICAS.map((n) => (n === 'precio_plan' ? 0 : 1)),
        coeficientes: NOMBRES_CARACTERISTICAS.map((n) => ({ pendientes_vencidas: 2, dia_vencimiento: -1 })[n] ?? 0),
        intercepto: 0,
        umbrales: { medio: 0.4, alto: 0.7 }
    };
    const base = Object.fromEntries(NOMBRES_CARACTERISTICAS.map((n) => [n, 0]));

    it('con todo en cero la probabilidad es 0.5', () => {
        assert.equal(probabilidad(modelo, aVector(base)), 0.5);
    });

    it('clasifica en bajo, medio y alto según los umbrales', () => {
        assert.equal(nivelDeRiesgo(0.2, modelo.umbrales), NIVEL.BAJO);
        assert.equal(nivelDeRiesgo(0.5, modelo.umbrales), NIVEL.MEDIO);
        assert.equal(nivelDeRiesgo(0.9, modelo.umbrales), NIVEL.ALTO);
    });

    it('explica el riesgo con las variables que lo suben', () => {
        const r = predecirRiesgo({ ...base, pendientes_vencidas: 3, dia_vencimiento: -2 }, modelo);
        assert.equal(r.nivel, NIVEL.ALTO);
        // dia_vencimiento también sube el riesgo, pero por estar bajo el promedio: no se muestra como motivo
        assert.deepEqual(r.factores.map((f) => f.variable), ['pendientes_vencidas']);
        assert.equal(r.factores[0].descripcion, 'facturas vencidas sin pagar');
    });

    it('falla si el modelo se entrenó con otras variables', () => {
        assert.throws(() => predecirRiesgo(base, { ...modelo, caracteristicas: ['otra'] }), /otras variables/);
    });

    it('el modelo entrenado tiene la forma esperada', () => {
        assert.deepEqual(modeloEntrenado.caracteristicas, [...NOMBRES_CARACTERISTICAS]);
        assert.equal(modeloEntrenado.coeficientes.length, NOMBRES_CARACTERISTICAS.length);
        assert.ok(modeloEntrenado.umbrales.alto > modeloEntrenado.umbrales.medio);
    });
});

describe('RiesgoService', () => {
    const repo = {
        clientesConPlanVigente: async () => [
            { id: 1, nombre: 'Ana', apellido: 'López', telefono: '9999', servicio_activo: 1, plan: 'Básico', precio: '500.00' },
            { id: 2, nombre: 'Luis', apellido: 'Pérez', telefono: null, servicio_activo: 0, plan: 'Básico', precio: '500.00' },
            { id: 3, nombre: 'Nuevo', apellido: '', telefono: null, servicio_activo: 1, plan: 'Básico', precio: '500.00' }
        ],
        historialFacturas: async () => [
            { cliente_id: 1, mes_facturado: '2026-09-01', fecha_vencimiento: '2026-09-21', fecha_pago: '2026-09-20', saldo: '500.00' },
            { cliente_id: 1, mes_facturado: '2026-10-01', fecha_vencimiento: '2026-10-21', fecha_pago: '2026-10-19', saldo: '500.00' },
            { cliente_id: 2, mes_facturado: '2026-08-01', fecha_vencimiento: '2026-08-21', fecha_pago: null, saldo: '500.00' },
            { cliente_id: 2, mes_facturado: '2026-09-01', fecha_vencimiento: '2026-09-21', fecha_pago: null, saldo: '500.00' },
            { cliente_id: 2, mes_facturado: '2026-10-01', fecha_vencimiento: '2026-10-21', fecha_pago: null, saldo: '450.00' }
        ]
    };
    const servicio = new RiesgoService({ riesgoRepository: repo, modelo: modeloEntrenado, hoy: () => '2026-12-01' });

    it('ordena la lista de cobro de mayor a menor riesgo', async () => {
        const { lista } = await servicio.listaDeCobro();
        assert.equal(lista[0].id, 2);
        for (let i = 1; i < lista.length; i++) assert.ok(lista[i - 1].probabilidad >= lista[i].probabilidad);
    });

    it('calcula la deuda vencida y el estado del servicio', async () => {
        const { lista } = await servicio.listaDeCobro();
        const moroso = lista.find((c) => c.id === 2);
        assert.equal(moroso.facturasVencidas, 3);
        assert.equal(moroso.deudaVencida, 1450);
        assert.equal(moroso.servicioActivo, false);
        assert.equal(lista.find((c) => c.id === 3).nombre, 'Nuevo');
    });

    it('resume cuántos clientes hay en cada nivel', async () => {
        const { resumen, fechaRef, deudaRiesgoAlto } = await servicio.listaDeCobro();
        assert.equal(fechaRef, '2026-12-01');
        assert.equal(resumen.alto + resumen.medio + resumen.bajo, 3);
        assert.ok(deudaRiesgoAlto >= 0);
    });

    it('usa la fecha de hoy si no se indica otra', () => {
        const s = new RiesgoService({ riesgoRepository: repo, modelo: modeloEntrenado });
        assert.match(s.hoy(), /^\d{4}-\d{2}-\d{2}$/);
    });
});
