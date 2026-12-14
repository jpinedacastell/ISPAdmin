const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// Sin base demo configurada, para probar que nunca se usa la real en su lugar
process.env.DEMO_DB_NAME = '';

const { enModoDemo, ejecutarComo } = require('../../src/config/contextoDemo');
const { usarBaseSegunSesion, bloquearEnDemo, MENSAJE_BLOQUEO } = require('../../src/middleware/modoDemo');
const { generarDatosDemo } = require('../../src/database/demo/datosDemo');
const db = require('../../src/config/database');

const resFalsa = () => {
    const res = { locals: {} };
    res.status = (codigo) => { res.codigo = codigo; return res; };
    res.json = (cuerpo) => { res.cuerpo = cuerpo; return res; };
    res.redirect = (url) => { res.redirigio = url; return res; };
    return res;
};

describe('usarBaseSegunSesion', () => {
    const modoPara = (session) => {
        const res = resFalsa();
        let modo;
        usarBaseSegunSesion({ session }, res, () => { modo = enModoDemo(); });
        assert.equal(res.locals.modoDemo, modo);
        return modo;
    };

    it('solo el usuario demo usa la base demo', () => {
        assert.equal(modoPara({ user: { demo: true } }), true);
        assert.equal(modoPara({ user: { demo: false } }), false);
        assert.equal(modoPara({ user: { id: 1 } }), false);
        assert.equal(modoPara({}), false);
    });

    it('dos peticiones simultáneas no se mezclan', async () => {
        const esperar = () => new Promise((listo) => { setTimeout(listo, 5); });
        const leer = async () => { await esperar(); return enModoDemo(); };
        assert.deepEqual(await Promise.all([ejecutarComo(true, leer), ejecutarComo(false, leer)]), [true, false]);
    });
});

describe('base de datos en modo demo', () => {
    it('falla si no está configurada, en vez de usar la real', async () => {
        for (const metodo of ['query', 'execute', 'getConnection']) {
            await assert.rejects(ejecutarComo(true, () => db[metodo]('SELECT 1')), /demo no está configurada/);
        }
    });
});

describe('bloquearEnDemo', () => {
    it('deja pasar a los demás usuarios', () => {
        let paso = false;
        ejecutarComo(false, () => bloquearEnDemo()({}, resFalsa(), () => { paso = true; }));
        assert.equal(paso, true);
    });

    it('responde 403 o redirige con un mensaje', () => {
        const json = resFalsa();
        ejecutarComo(true, () => bloquearEnDemo()({}, json, assert.fail));
        assert.equal(json.codigo, 403);

        const pagina = resFalsa();
        const mensajes = [];
        ejecutarComo(true, () => bloquearEnDemo('/configuracion')({ flash: (_, m) => mensajes.push(m) }, pagina, assert.fail));
        assert.equal(pagina.redirigio, '/configuracion');
        assert.deepEqual(mensajes, [MENSAJE_BLOQUEO]);
    });
});

describe('generarDatosDemo', () => {
    for (const fecha of ['2026-12-14', '2027-01-01', '2027-02-28']) {
        it(`genera datos coherentes el ${fecha}`, () => {
            const { clientes, facturas, gastos, tickets } = generarDatosDemo(new Date(`${fecha}T15:00:00Z`));
            assert.equal(new Set(facturas.map((f) => `${f.cliente}|${f.mes}`)).size, facturas.length);
            assert.ok(facturas.every((f) => f.emision <= fecha && (f.pago === null || f.pago <= fecha)));
            assert.ok(facturas.some((f) => f.pago === null && f.vencimiento < fecha));
            assert.ok(facturas.some((f) => f.pago === null && f.mes.slice(0, 7) === fecha.slice(0, 7)));
            assert.ok([...gastos, ...tickets].every((x) => x.fecha <= fecha));
            assert.ok(clientes.every((c) => c.email.endsWith('@ejemplo.com') && c.telefono.startsWith('0000-')));
        });
    }
});
