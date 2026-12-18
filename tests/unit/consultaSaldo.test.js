const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { nuevoToken, tokenValido, armarConsulta, primerNombre } = require('../../src/domain/clientes/consultaSaldo');
const { ClienteService } = require('../../src/services/clientes/ClienteService');

describe('token de consulta', () => {
    it('es de 32 caracteres, distinto cada vez y pasa la validación', () => {
        const a = nuevoToken();
        const b = nuevoToken();
        assert.equal(a.length, 32);
        assert.notEqual(a, b);
        assert.ok(tokenValido(a));
    });

    it('rechaza tokens cortos, con caracteres raros o que no son texto', () => {
        assert.equal(tokenValido('abc'), false);
        assert.equal(tokenValido('../'.repeat(11) + 'ab'), false);
        assert.equal(tokenValido(null), false);
        assert.equal(tokenValido(['x'.repeat(32)]), false);
    });
});

describe('armarConsulta', () => {
    const estado = {
        cliente: { nombre: 'María José', apellido: 'Reyes', telefono: '99887766', dni: '0801', plan_nombre: 'Básico 15MB' },
        facturas: [
            { mes: '2026-10', vencimiento: '2026-10-20', total: 500, pagado: 500, saldo: 0 },
            { mes: '2026-11', vencimiento: '2026-11-20', total: 500, pagado: 200, saldo: 300 },
            { mes: '2026-12', vencimiento: '2026-12-20', total: 500, pagado: 0, saldo: 500 }
        ],
        abonos: [1, 2, 3, 4, 5, 6].map((n) => ({ fecha: `2026-0${n}-10T15:00:00Z`, monto: n * 100, comprobante: `c${n}.png` })),
        totales: { saldoPendiente: 800, saldoFavor: 0 }
    };

    it('solo deja el primer nombre y nada de apellido, teléfono, DNI ni comprobantes', () => {
        const c = armarConsulta(estado, '2026-12-18');
        assert.equal(c.nombre, 'María');
        const texto = JSON.stringify(c);
        for (const privado of ['Reyes', '99887766', '0801', 'c6.png']) assert.ok(!texto.includes(privado), privado);
    });

    it('lista las facturas con saldo y marca las vencidas', () => {
        const c = armarConsulta(estado, '2026-12-18');
        assert.deepEqual(c.pendientes.map((f) => [f.mes, f.vencida]), [['2026-11', true], ['2026-12', false]]);
        assert.equal(c.saldoPendiente, 800);
        assert.equal(c.alDia, false);
        assert.equal(c.plan, 'Básico 15MB');
    });

    it('muestra los 5 abonos más recientes primero', () => {
        const c = armarConsulta(estado, '2026-12-18');
        assert.deepEqual(c.ultimosAbonos.map((a) => a.monto), [600, 500, 400, 300, 200]);
    });

    it('un cliente sin saldo queda al día', () => {
        const c = armarConsulta({ ...estado, facturas: [estado.facturas[0]] }, '2026-12-18');
        assert.equal(c.alDia, true);
        assert.equal(primerNombre('  '), 'cliente');
    });
});

describe('ClienteService: enlace y consulta', () => {
    let tokens;
    let servicio;

    beforeEach(() => {
        tokens = { 1: null };
        servicio = new ClienteService({
            clienteRepository: {
                tokenConsulta: async (id) => (id in tokens ? tokens[id] : undefined),
                guardarTokenConsulta: async (id, token) => { tokens[id] = token; },
                idPorTokenConsulta: async (token) => Number(Object.keys(tokens).find((id) => tokens[id] === token)) || null,
                obtenerConPlanActivo: async (id) => (id == 1 ? { id: 1, nombre: 'Ana', plan_nombre: 'Plus' } : undefined),
                facturasDeCliente: async () => [],
                estadoDePago: async () => ({ saldo_favor: 0 })
            },
            movimientoRepository: { pagosDeCliente: async () => [] },
            planRepository: {},
            enTransaccion: async () => {},
            asegurarEsquemaFacturas: async () => {}
        });
    });

    it('crea el token la primera vez y después devuelve el mismo', async () => {
        const primero = await servicio.enlaceConsulta(1);
        assert.ok(tokenValido(primero));
        assert.equal(await servicio.enlaceConsulta(1), primero);
    });

    it('cambiar el enlace deja sin servir el anterior', async () => {
        const viejo = await servicio.enlaceConsulta(1);
        const nuevo = await servicio.enlaceConsulta(1, { nuevo: true });
        assert.notEqual(viejo, nuevo);
        assert.equal(await servicio.consultaPublica(viejo), null);
        assert.equal((await servicio.consultaPublica(nuevo)).nombre, 'Ana');
    });

    it('no crea enlaces para clientes que no existen', async () => {
        assert.equal(await servicio.enlaceConsulta(99), null);
    });

    it('un token mal formado ni siquiera llega a la base', async () => {
        servicio.clientes.idPorTokenConsulta = async () => { throw new Error('no debía consultar'); };
        assert.equal(await servicio.consultaPublica('corto'), null);
    });
});

describe('GET /consulta/:token', () => {
    const TOKEN = 'A'.repeat(32);
    let servidor;
    let url;

    before(async () => {
        const simular = (modulo, exportaciones) => {
            const archivo = require.resolve(modulo);
            require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
        };
        simular('../../src/services/clientes', {
            consultaPublica: async (token) => (token === TOKEN ? {
                nombre: 'Ana',
                plan: 'Plus',
                pendientes: [{ mes: '2026-11', vencimiento: '2026-11-20', total: 500, pagado: 0, saldo: 500, vencida: true }],
                ultimosAbonos: [{ fecha: '2026-10-10T15:00:00Z', monto: 500 }],
                saldoPendiente: 500,
                saldoFavor: 0,
                alDia: false
            } : null)
        });
        simular('../../src/services/configuracion', { obtener: async () => ({}) });
        delete process.env.DEMO_DB_NAME;

        const app = express();
        app.set('view engine', 'ejs');
        app.set('views', path.join(__dirname, '../../src/views'));
        app.locals.sistema = { nombreSistema: 'ISP Admin', logoUrl: '/img/Logo.png', empresa: { nombre: 'CONETXA', telefono: '(504) 8780-3554' } };
        app.use('/consulta', require('../../src/routes/consultaRoutes'));
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/consulta`;
    });

    after(() => servidor.close());

    it('muestra el saldo sin dejar rastro en caché ni buscadores', async () => {
        const r = await fetch(`${url}/${TOKEN}`);
        const html = await r.text();
        assert.equal(r.status, 200);
        assert.equal(r.headers.get('cache-control'), 'private, no-store');
        assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
        assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
        assert.match(html, /Hola, Ana/);
        assert.match(html, /L 500\.00/);
        assert.match(html, /Noviembre de 2026|Noviembre 2026/);
        assert.match(html, /Vencida/);
        assert.match(html, /wa\.me\/50487803554/);
    });

    it('un enlace que no existe da 404 con un mensaje claro', async () => {
        const r = await fetch(`${url}/${'B'.repeat(32)}`);
        assert.equal(r.status, 404);
        assert.match(await r.text(), /Este enlace no funciona/);
    });
});
