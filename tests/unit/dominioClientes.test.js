const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { ClienteId, ClienteIdInvalidoError } = require('../../src/domain/clientes/ClienteId');
const { normalizarDatosCliente, validarDatosCliente, CAMPOS_UNICOS, DNI_LONGITUD } = require('../../src/domain/clientes/datosCliente');
const { DependenciaCliente, DependenciaBloqueante, DependenciaEnCascada, DEPENDENCIAS_CLIENTE } = require('../../src/domain/clientes/dependenciasCliente');
const { ResultadoEliminacion, TIPO_RESULTADO } = require('../../src/domain/clientes/ResultadoEliminacion');

const datosValidos = () => normalizarDatosCliente({
    nombre: 'Ana', apellido: 'López', dni: '0801199912345', email: 'ana@correo.com', plan_id: '2'
});

describe('ClienteId', () => {
    it('acepta enteros positivos, también si llegan como texto', () => {
        assert.equal(new ClienteId(7).valor, 7);
        assert.equal(new ClienteId('15').valor, 15);
    });

    for (const invalido of [0, -3, 1.5, 'abc', '', null, undefined]) {
        it(`rechaza ${JSON.stringify(invalido)}`, () => {
            assert.throws(() => new ClienteId(invalido), ClienteIdInvalidoError);
        });
    }

    it('el error dice qué valor llegó', () => {
        assert.throws(() => new ClienteId('x'), { name: 'ClienteIdInvalidoError', message: /"x"/ });
    });
});

describe('normalizarDatosCliente', () => {
    it('recorta espacios y pasa el email a minúsculas', () => {
        const d = normalizarDatosCliente({ nombre: '  Ana ', apellido: 'López ', email: ' ANA@Correo.COM ' });
        assert.equal(d.nombre, 'Ana');
        assert.equal(d.apellido, 'López');
        assert.equal(d.email, 'ana@correo.com');
    });

    it('guarda los vacíos como null para no chocar con los UNIQUE de dni y email', () => {
        const d = normalizarDatosCliente({ nombre: 'Ana', apellido: 'López', dni: '   ', email: '' });
        assert.equal(d.dni, null);
        assert.equal(d.email, null);
        assert.equal(d.telefono, null);
        assert.equal(d.plan_id, null);
    });
});

describe('validarDatosCliente', () => {
    it('no devuelve error con datos completos', () => {
        assert.equal(validarDatosCliente(datosValidos(), { requierePlan: true }), null);
    });

    it('exige nombre y apellido', () => {
        const d = { ...datosValidos(), apellido: null };
        assert.equal(validarDatosCliente(d, { requierePlan: false }), 'Nombre y apellido son obligatorios');
    });

    it('exige plan solo cuando se pide', () => {
        const d = { ...datosValidos(), plan_id: null };
        assert.equal(validarDatosCliente(d, { requierePlan: true }), 'Debe seleccionar un plan');
        assert.equal(validarDatosCliente(d, { requierePlan: false }), null);
    });

    it(`el DNI debe tener ${DNI_LONGITUD} dígitos`, () => {
        const d = { ...datosValidos(), dni: '0801-1999' };
        assert.match(validarDatosCliente(d, { requierePlan: true }), /DNI/);
    });

    it('valida el formato del email', () => {
        const d = { ...datosValidos(), email: 'ana@correo' };
        assert.equal(validarDatosCliente(d, { requierePlan: true }), 'El email no tiene un formato válido');
    });

    it('rechaza dominios con puntos seguidos o al inicio', () => {
        for (const email of ['ana@correo..com', 'ana@.com']) {
            assert.equal(validarDatosCliente({ ...datosValidos(), email }, { requierePlan: true }), 'El email no tiene un formato válido');
        }
    });

    it('dni y email vacíos son válidos', () => {
        const d = { ...datosValidos(), dni: null, email: null };
        assert.equal(validarDatosCliente(d, { requierePlan: true }), null);
    });

    it('declara dni y email como campos únicos', () => {
        assert.deepEqual(CAMPOS_UNICOS.map((c) => c.campo), ['dni', 'email']);
    });
});

describe('dependencias del cliente', () => {
    it('una dependencia bloqueante impide eliminar si hay registros', () => {
        const dep = new DependenciaBloqueante({ tabla: 'facturas', descripcion: 'facturas' });
        assert.equal(dep.impideEliminar(3), true);
        assert.equal(dep.impideEliminar(0), false);
    });

    it('una dependencia en cascada nunca impide eliminar', () => {
        const dep = new DependenciaEnCascada({ tabla: 'tickets', descripcion: 'tickets' });
        assert.equal(dep.impideEliminar(10), false);
    });

    it('la clase base obliga a implementar impideEliminar', () => {
        const dep = new DependenciaCliente({ tabla: 'x', descripcion: 'x' });
        assert.throws(() => dep.impideEliminar(1), /debe implementar impideEliminar/);
    });

    it('facturas, movimientos y contratos bloquean; el resto va en cascada', () => {
        const bloqueantes = DEPENDENCIAS_CLIENTE.filter((d) => d instanceof DependenciaBloqueante).map((d) => d.tabla);
        assert.deepEqual(bloqueantes, ['facturas', 'movimientos_financieros', 'contratos']);
    });
});

describe('ResultadoEliminacion', () => {
    it('crea cada tipo de resultado con su detalle', () => {
        const detalle = [{ descripcion: 'tickets', cantidad: 2 }];
        assert.equal(ResultadoEliminacion.eliminado(detalle).tipo, TIPO_RESULTADO.ELIMINADO);
        assert.equal(ResultadoEliminacion.bloqueado(detalle).detalle[0].cantidad, 2);
        assert.deepEqual(ResultadoEliminacion.noEncontrado().detalle, []);
    });

    it('es inmutable', () => {
        const r = ResultadoEliminacion.eliminado([]);
        assert.ok(Object.isFrozen(r));
        assert.ok(Object.isFrozen(r.detalle));
    });
});
