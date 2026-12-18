const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { clasificarCortes, diasEntre } = require('../../src/domain/clientes/cortes');
const { CorteService, ErrorCorte, hoyEnHonduras } = require('../../src/services/cortes/CorteService');

const cliente = (datos) => ({
    id: 1, nombre: 'Ana', apellido: 'López', telefono: '99990000', servicio: 'activo', fecha_corte: null,
    vencimiento_mas_antiguo: null, deuda_vencida: '0.00', facturas_vencidas: 0, ...datos
});

describe('clasificarCortes', () => {
    const hoy = '2026-12-18';

    it('cuenta los días entre fechas', () => {
        assert.equal(diasEntre('2026-12-10', '2026-12-18'), 8);
        assert.equal(diasEntre('2026-11-30', '2026-12-01'), 1);
    });

    it('manda a cortar solo a quien pasa los días de gracia', () => {
        const r = clasificarCortes({
            hoy,
            diasGracia: 5,
            clientes: [
                cliente({ id: 1, vencimiento_mas_antiguo: '2026-12-13', deuda_vencida: '500.00', facturas_vencidas: 1 }), // 5 días: todavía no
                cliente({ id: 2, vencimiento_mas_antiguo: '2026-12-12', deuda_vencida: '500.00', facturas_vencidas: 1 }), // 6 días
                cliente({ id: 3 }) // al día
            ]
        });
        assert.deepEqual(r.porCortar.map((c) => c.id), [2]);
        assert.equal(r.porCortar[0].dias_vencido, 6);
        assert.equal(r.porCortar[0].deuda_vencida, 500);
        assert.equal(r.resumen.deudaPorCortar, 500);
    });

    it('ordena la lista de corte por los días de atraso', () => {
        const r = clasificarCortes({
            hoy,
            diasGracia: 0,
            clientes: [
                cliente({ id: 1, vencimiento_mas_antiguo: '2026-12-01', deuda_vencida: 100 }),
                cliente({ id: 2, vencimiento_mas_antiguo: '2026-09-01', deuda_vencida: 100 }),
                cliente({ id: 3, vencimiento_mas_antiguo: '2026-12-01', deuda_vencida: 900 })
            ]
        });
        assert.deepEqual(r.porCortar.map((c) => c.id), [2, 3, 1]);
    });

    it('separa a los cortados que ya pagaron de los que todavía deben', () => {
        const r = clasificarCortes({
            hoy,
            diasGracia: 5,
            clientes: [
                cliente({ id: 1, servicio: 'cortado' }),
                cliente({ id: 2, servicio: 'cortado', vencimiento_mas_antiguo: '2026-10-01', deuda_vencida: '1000' })
            ]
        });
        assert.deepEqual(r.porReconectar.map((c) => c.id), [1]);
        assert.deepEqual(r.cortados.map((c) => c.id), [2]);
        assert.equal(r.porCortar.length, 0);
        assert.deepEqual(r.resumen, { porCortar: 0, porReconectar: 1, cortados: 1, deudaPorCortar: 0 });
    });
});

describe('CorteService', () => {
    let clientes;
    let historial;
    let servicio;

    // Repositorio en memoria con la misma interfaz que CorteRepository
    const repo = () => ({
        diasGracia: async () => 5,
        clientesConDeuda: async (hoy) => {
            assert.equal(hoy, '2026-12-18');
            return Object.values(clientes).map((c) => cliente(c));
        },
        historial: async ({ clienteId } = {}) => historial.filter((h) => !clienteId || h.clienteId === clienteId),
        servicioDe: async (id) => clientes[id] ?? null,
        deudaVencida: async (id) => Number(clientes[id].deuda_vencida || 0),
        cambiarServicio: async (id, estado) => { clientes[id].servicio = estado; },
        registrar: async (fila) => { historial.push(fila); }
    });

    beforeEach(() => {
        clientes = {
            1: { id: 1, nombre: 'Ana', apellido: 'López', servicio: 'activo', vencimiento_mas_antiguo: '2026-11-01', deuda_vencida: 750 },
            2: { id: 2, nombre: 'Luis', apellido: 'Paz', servicio: 'cortado', deuda_vencida: 0 }
        };
        historial = [];
        const cortes = repo();
        servicio = new CorteService({
            corteRepository: cortes,
            enTransaccion: (trabajo) => trabajo({ cortes }),
            // mediodía del 18 de diciembre en Honduras
            ahora: () => new Date('2026-12-18T18:00:00Z')
        });
    });

    it('usa la fecha de Honduras', () => {
        assert.equal(hoyEnHonduras(new Date('2026-12-18T03:00:00Z')), '2026-12-17');
        assert.equal(hoyEnHonduras(new Date('2026-12-18T07:00:00Z')), '2026-12-18');
    });

    it('arma la lista con los días de gracia', async () => {
        const lista = await servicio.listaDeCortes();
        assert.equal(lista.diasGracia, 5);
        assert.deepEqual(lista.porCortar.map((c) => c.id), [1]);
        assert.deepEqual(lista.porReconectar.map((c) => c.id), [2]);
    });

    it('cortar cambia el servicio y guarda quién lo hizo y cuánto debía', async () => {
        const r = await servicio.cortar(1, { id: 9, nombre: 'Jorge' }, '  ');
        assert.deepEqual(r, { cliente: 'Ana López', servicio: 'cortado', deuda: 750 });
        assert.equal(clientes[1].servicio, 'cortado');
        assert.deepEqual(historial, [{
            clienteId: 1, accion: 'corte', motivo: 'Falta de pago', deuda: 750, usuarioId: 9, usuarioNombre: 'Jorge'
        }]);
    });

    it('reconectar guarda la nota y recorta motivos muy largos', async () => {
        await servicio.reconectar(2, { id: 9, usuario: 'admin' }, 'x'.repeat(300));
        assert.equal(clientes[2].servicio, 'activo');
        assert.equal(historial[0].accion, 'reconexion');
        assert.equal(historial[0].motivo.length, 255);
        assert.equal(historial[0].usuarioNombre, 'admin');
    });

    it('no corta dos veces ni reconecta a quien ya está activo', async () => {
        await assert.rejects(servicio.cortar(2, {}), (e) => e instanceof ErrorCorte && e.estado === 409);
        await assert.rejects(servicio.reconectar(1, {}), (e) => e instanceof ErrorCorte && e.estado === 409);
        assert.equal(historial.length, 0);
    });

    it('avisa si el cliente no existe', async () => {
        await assert.rejects(servicio.cortar(99, {}), (e) => e.estado === 404 && e.message === 'Cliente no encontrado');
    });
});
