const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { verifyToken, checkNotAuthenticated } = require('../../src/middleware/auth');
const { seguridadHeaders } = require('../../src/middleware/seguridadHeaders');
const { crearHealthRouter } = require('../../src/routes/healthRoutes');
const { SaludRepository } = require('../../src/repositories/SaludRepository');

function resFalsa() {
    const res = { locals: {}, headers: {}, codigo: 200 };
    res.redirect = (url) => { res.redirigio = url; return res; };
    res.status = (c) => { res.codigo = c; return res; };
    res.json = (cuerpo) => { res.cuerpo = cuerpo; return res; };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    return res;
}

describe('verifyToken', () => {
    it('sin sesión redirige al login', () => {
        const res = resFalsa();
        let siguio = false;
        verifyToken({ session: {}, headers: { accept: 'text/html' } }, res, () => { siguio = true; });
        assert.equal(res.redirigio, '/auth/login');
        assert.equal(siguio, false);
    });

    it('sin sesión en una petición JSON responde 401', () => {
        const res = resFalsa();
        verifyToken({ session: {}, headers: { accept: 'application/json' } }, res, () => {});
        assert.equal(res.codigo, 401);
        assert.deepEqual(res.cuerpo, { error: 'No autorizado' });
    });

    it('sin sesión en una petición AJAX responde 401', () => {
        const res = resFalsa();
        verifyToken({ session: {}, xhr: true, headers: { accept: '*/*' } }, res, () => {});
        assert.equal(res.codigo, 401);
    });

    it('con sesión deja pasar y expone el usuario a las vistas', () => {
        const res = resFalsa();
        let siguio = false;
        verifyToken({ session: { user: { id: 1 } }, path: '/clientes/5', headers: {} }, res, () => { siguio = true; });
        assert.equal(siguio, true);
        assert.deepEqual(res.locals.user, { id: 1 });
        assert.equal(res.locals.currentPage, 'clientes');
    });

    it('checkNotAuthenticated manda al dashboard si ya hay sesión', () => {
        const res = resFalsa();
        checkNotAuthenticated({ session: { user: { id: 1 } } }, res, () => {});
        assert.equal(res.redirigio, '/dashboard');
        let siguio = false;
        checkNotAuthenticated({ session: {} }, resFalsa(), () => { siguio = true; });
        assert.equal(siguio, true);
    });
});

describe('seguridadHeaders', () => {
    it('agrega los headers de seguridad y continúa', () => {
        const res = resFalsa();
        let siguio = false;
        seguridadHeaders({}, res, () => { siguio = true; });
        assert.equal(siguio, true);
        assert.equal(res.headers['X-Frame-Options'], 'SAMEORIGIN');
        assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
        assert.match(res.headers['Content-Security-Policy'], /frame-ancestors 'self'/);
        assert.match(res.headers['Strict-Transport-Security'], /max-age=31536000/);
        // el GPS solo para este sitio (mapa de clientes); cámara y micrófono siguen bloqueados
        assert.equal(res.headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=(self)');
    });
});

describe('GET /api/health', () => {
    let servidor;
    let baseUrl;
    let bdArriba = true;

    before(async () => {
        const app = express();
        app.disable('x-powered-by');
        app.use('/api', crearHealthRouter({ ping: async () => { if (!bdArriba) throw new Error('caída'); } }));
        servidor = app.listen(0);
        await new Promise((r) => servidor.once('listening', r));
        baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    });

    after(() => servidor.close());

    it('responde 200 en JSON cuando la BD contesta', async () => {
        bdArriba = true;
        const r = await fetch(`${baseUrl}/api/health`);
        assert.equal(r.status, 200);
        assert.match(r.headers.get('content-type'), /application\/json/);
        const cuerpo = await r.json();
        assert.equal(cuerpo.status, 'ok');
        assert.equal(cuerpo.baseDatos, 'ok');
    });

    it('responde 503 cuando la BD no contesta', async () => {
        bdArriba = false;
        const r = await fetch(`${baseUrl}/api/health`);
        assert.equal(r.status, 503);
        assert.equal((await r.json()).status, 'degradado');
    });
});

describe('SaludRepository', () => {
    it('hace un SELECT 1 sobre el pool', async () => {
        const consultas = [];
        await new SaludRepository({ query: async (sql) => { consultas.push(sql); } }).ping();
        assert.deepEqual(consultas, ['SELECT 1']);
    });
});
