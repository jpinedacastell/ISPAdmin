const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { ClienteService, RESULTADO_ESTADO } = require('../../src/services/clientes/ClienteService');
const { EliminarClienteService } = require('../../src/services/clientes/EliminarClienteService');
const { ConfiguracionService } = require('../../src/services/configuracion/ConfiguracionService');
const { ClienteId } = require('../../src/domain/clientes/ClienteId');
const { TIPO_RESULTADO } = require('../../src/domain/clientes/ResultadoEliminacion');
const { CONFIG_POR_DEFECTO } = require('../../src/domain/configuracion/configuracionSistema');

// Repositorio falso: cada método devuelve lo configurado y anota la llamada
function repoFalso(respuestas = {}) {
    const llamadas = [];
    const repo = new Proxy({}, {
        get: (_, metodo) => {
            if (metodo === 'llamadas') return llamadas;
            return async (...args) => {
                llamadas.push([metodo, ...args]);
                const r = respuestas[metodo];
                return typeof r === 'function' ? r(...args) : r;
            };
        }
    });
    return repo;
}

function crearServicio(respuestas) {
    const clientes = repoFalso(respuestas);
    const planes = { listarActivos: async () => [{ id: 1 }] };
    let esquemaAsegurado = false;
    const servicio = new ClienteService({
        clienteRepository: clientes,
        planRepository: planes,
        enTransaccion: (trabajo) => trabajo({ clientes }),
        asegurarEsquemaFacturas: async () => { esquemaAsegurado = true; }
    });
    return { servicio, clientes, esquemaAsegurado: () => esquemaAsegurado };
}

const nombres = (repo) => repo.llamadas.map(([m]) => m);

describe('ClienteService', () => {
    it('delega las consultas simples al repositorio', async () => {
        const { servicio, clientes } = crearServicio({ listarConPlan: [{ id: 1 }], obtenerConPlanVigente: { id: 4 } });
        assert.deepEqual(await servicio.listar(), [{ id: 1 }]);
        assert.deepEqual(await servicio.planesActivos(), [{ id: 1 }]);
        assert.deepEqual(await servicio.obtenerParaEdicion(4), { id: 4 });
        await servicio.agregarNota(4, 'llamar');
        await servicio.eliminarNota(9, 4);
        assert.deepEqual(nombres(clientes).slice(-2), ['agregarNota', 'eliminarNota']);
    });

    it('obtenerDetalle devuelve null si el cliente no existe', async () => {
        const { servicio, esquemaAsegurado } = crearServicio({ obtenerConPlanActivo: null });
        assert.equal(await servicio.obtenerDetalle(99), null);
        assert.equal(esquemaAsegurado(), false);
    });

    it('obtenerDetalle junta cliente, facturas, estado de pago, tickets y notas', async () => {
        const { servicio, esquemaAsegurado } = crearServicio({
            obtenerConPlanActivo: { id: 3 }, facturasDeCliente: ['f'], estadoDePago: 'al día',
            ticketsDeCliente: ['t'], notasDeCliente: ['n']
        });
        const detalle = await servicio.obtenerDetalle(3);
        assert.deepEqual(detalle, { cliente: { id: 3 }, facturas: ['f'], estadoPago: 'al día', tickets: ['t'], notas: ['n'] });
        assert.equal(esquemaAsegurado(), true);
    });

    it('crear no inserta si hay un duplicado', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: 'Ya existe un cliente con este DNI' });
        assert.deepEqual(await servicio.crear({ plan_id: '1' }), { duplicado: 'Ya existe un cliente con este DNI' });
        assert.ok(!nombres(clientes).includes('insertar'));
    });

    it('crear inserta y asigna el plan inicial', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: null, insertar: 25 });
        assert.deepEqual(await servicio.crear({ plan_id: '2' }), { clienteId: 25 });
        assert.deepEqual(clientes.llamadas.at(-1), ['asignarPlanInicial', 25, '2']);
    });

    it('actualizar se detiene si el DNI o email es de otro cliente', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: 'dup' });
        assert.deepEqual(await servicio.actualizar('3', {}, '1'), { duplicado: 'dup' });
        assert.deepEqual(clientes.llamadas[0], ['buscarDuplicado', {}, 3]);
    });

    it('actualizar sin plan no toca el historial de planes', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: null, obtenerConPlanVigente: { id: 3 } });
        assert.deepEqual(await servicio.actualizar('3', {}, undefined), { cliente: { id: 3 } });
        assert.ok(!nombres(clientes).includes('planVigente'));
    });

    it('actualizar con el mismo plan no lo cambia', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: null, planVigente: { plan_id: 2 } });
        await servicio.actualizar('3', {}, '2');
        assert.ok(!nombres(clientes).includes('cerrarPlanVigente'));
    });

    it('actualizar con otro plan cierra el vigente y asigna el nuevo', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: null, planVigente: { plan_id: 2 } });
        await servicio.actualizar('3', {}, '4');
        const n = nombres(clientes);
        assert.ok(n.indexOf('cerrarPlanVigente') < n.indexOf('asignarPlanDesdeHoy'));
    });

    it('actualizar asigna plan a un cliente que no tenía', async () => {
        const { servicio, clientes } = crearServicio({ buscarDuplicado: null, planVigente: null });
        await servicio.actualizar('3', {}, '1');
        assert.ok(!nombres(clientes).includes('cerrarPlanVigente'));
        assert.ok(nombres(clientes).includes('asignarPlanDesdeHoy'));
    });

    it('cambiarEstado cubre cliente inexistente, sin plan, sin cambios y cambiado', async () => {
        const casos = [
            [{ existe: false }, { tipo: RESULTADO_ESTADO.NO_ENCONTRADO }],
            [{ existe: true, planVigenteConEstado: null }, { tipo: RESULTADO_ESTADO.SIN_PLAN }],
            [{ existe: true, planVigenteConEstado: { id: 1, activo: 1 }, cambiarEstadoPlan: 0 }, { tipo: RESULTADO_ESTADO.NO_ACTUALIZADO }],
            [{ existe: true, planVigenteConEstado: { id: 1, activo: 1 }, cambiarEstadoPlan: 1 }, { tipo: RESULTADO_ESTADO.CAMBIADO, activo: false }]
        ];
        for (const [respuestas, esperado] of casos) {
            const { servicio } = crearServicio(respuestas);
            assert.deepEqual(await servicio.cambiarEstado('5'), esperado);
        }
    });

    it('eliminar usa EliminarClienteService dentro de la transacción', async () => {
        const { servicio } = crearServicio({ existe: false });
        const r = await servicio.eliminar(new ClienteId(5));
        assert.equal(r.tipo, TIPO_RESULTADO.NO_ENCONTRADO);
    });
});

describe('EliminarClienteService', () => {
    const conConteos = (conteos) => repoFalso({ existe: true, contarRelacionados: (tabla) => conteos[tabla] ?? 0 });

    it('devuelve NO_ENCONTRADO si el cliente no existe', async () => {
        const repo = repoFalso({ existe: false });
        const r = await new EliminarClienteService({ clienteRepository: repo }).ejecutar(new ClienteId(1));
        assert.equal(r.tipo, TIPO_RESULTADO.NO_ENCONTRADO);
    });

    it('bloquea si el cliente tiene facturas y no borra nada', async () => {
        const repo = conConteos({ facturas: 12, tickets: 2 });
        const r = await new EliminarClienteService({ clienteRepository: repo }).ejecutar(new ClienteId(1));
        assert.equal(r.tipo, TIPO_RESULTADO.BLOQUEADO);
        assert.deepEqual(r.detalle, [{ descripcion: 'facturas', cantidad: 12 }]);
        assert.ok(!nombres(repo).includes('eliminar'));
    });

    it('elimina e informa lo que se borró en cascada', async () => {
        const repo = conConteos({ tickets: 2, cliente_plan: 1 });
        const r = await new EliminarClienteService({ clienteRepository: repo }).ejecutar(new ClienteId(1));
        assert.equal(r.tipo, TIPO_RESULTADO.ELIMINADO);
        assert.deepEqual(r.detalle.map((d) => d.descripcion).sort(), ['historial de planes', 'tickets']);
    });
});

describe('ConfiguracionService', () => {
    it('lee la BD una sola vez y luego usa la caché', async () => {
        const repo = repoFalso({ obtenerSistema: { nombreSistema: 'Conetxa' } });
        const servicio = new ConfiguracionService({ configuracionRepository: repo });
        await servicio.obtener();
        await servicio.obtener();
        assert.equal(nombres(repo).filter((m) => m === 'obtenerSistema').length, 1);
    });

    it('no mezcla la configuración real con la de la demo', async () => {
        let modo = 'real';
        const repo = repoFalso({ obtenerSistema: () => ({ nombreSistema: modo }) });
        const servicio = new ConfiguracionService({ configuracionRepository: repo, claveCache: () => modo });
        assert.equal((await servicio.obtener()).nombreSistema, 'real');
        modo = 'demo';
        assert.equal((await servicio.obtener()).nombreSistema, 'demo');
        await servicio.guardarGeneral({ nombreSistema: 'otro' });
        modo = 'real';
        await servicio.obtener();
        assert.equal(nombres(repo).filter((m) => m === 'obtenerSistema').length, 2);
    });

    it('usa los valores por defecto si no hay fila', async () => {
        const servicio = new ConfiguracionService({ configuracionRepository: repoFalso({ obtenerSistema: null }) });
        assert.equal(await servicio.obtener(), CONFIG_POR_DEFECTO);
    });

    it('usa los valores por defecto si la tabla todavía no existe', async () => {
        const error = Object.assign(new Error('no existe'), { code: 'ER_NO_SUCH_TABLE' });
        const repo = repoFalso({ obtenerSistema: () => { throw error; } });
        assert.equal(await new ConfiguracionService({ configuracionRepository: repo }).obtener(), CONFIG_POR_DEFECTO);
    });

    it('propaga otros errores de la BD', async () => {
        const repo = repoFalso({ obtenerSistema: () => { throw new Error('conexión rechazada'); } });
        await assert.rejects(new ConfiguracionService({ configuracionRepository: repo }).obtener(), /conexión rechazada/);
    });

    it('cada cambio limpia la caché', async () => {
        const repo = repoFalso({ obtenerSistema: { nombreSistema: 'A' }, obtenerFacturacion: { diaGeneracion: 1 } });
        const servicio = new ConfiguracionService({ configuracionRepository: repo });
        for (const guardar of [() => servicio.guardarGeneral({ nombreSistema: 'B' }), () => servicio.guardarLogo('/img/x.png'), () => servicio.guardarEmpresa({})]) {
            await servicio.obtener();
            await guardar();
        }
        assert.equal(nombres(repo).filter((m) => m === 'obtenerSistema').length, 3);
        assert.deepEqual(await servicio.obtenerFacturacion(), { diaGeneracion: 1 });
        await servicio.guardarFacturacion({ diaGeneracion: 2 });
        assert.equal(nombres(repo).at(-1), 'guardarFacturacion');
    });
});
