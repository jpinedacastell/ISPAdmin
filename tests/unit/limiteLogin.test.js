const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const express = require('express');
const { LimiteIntentos, mensajeBloqueo } = require('../../src/domain/seguridad/limiteIntentos');

const MINUTO = 60 * 1000;

describe('LimiteIntentos', () => {
    let reloj;
    let limite;
    beforeEach(() => {
        reloj = 1_000_000;
        limite = new LimiteIntentos({ maxIntentos: 3, ventanaMs: 10 * MINUTO, bloqueoMs: 5 * MINUTO, ahora: () => reloj });
    });

    it('bloquea al llegar al máximo de fallos', () => {
        assert.equal(limite.registrarFallo('admin').bloqueado, false);
        assert.equal(limite.registrarFallo('admin').bloqueado, false);
        const estado = limite.registrarFallo('admin');
        assert.equal(estado.bloqueado, true);
        assert.equal(estado.segundosRestantes, 300);
    });

    it('no distingue mayúsculas ni espacios en el usuario', () => {
        limite.registrarFallo('Admin');
        limite.registrarFallo(' admin ');
        assert.equal(limite.registrarFallo('ADMIN').bloqueado, true);
        assert.equal(limite.estado('admin').bloqueado, true);
    });

    it('un usuario bloqueado no afecta a otro', () => {
        for (let i = 0; i < 3; i++) limite.registrarFallo('admin');
        assert.equal(limite.estado('cajero').bloqueado, false);
    });

    it('el bloqueo se termina solo', () => {
        for (let i = 0; i < 3; i++) limite.registrarFallo('admin');
        reloj += 5 * MINUTO;
        assert.equal(limite.estado('admin').bloqueado, false);
        // después del bloqueo vuelve a tener todos sus intentos
        assert.equal(limite.registrarFallo('admin').bloqueado, false);
    });

    it('los fallos viejos fuera de la ventana no cuentan', () => {
        limite.registrarFallo('admin');
        limite.registrarFallo('admin');
        reloj += 11 * MINUTO;
        assert.equal(limite.registrarFallo('admin').bloqueado, false);
    });

    it('entrar bien borra los fallos', () => {
        limite.registrarFallo('admin');
        limite.registrarFallo('admin');
        limite.limpiar('admin');
        assert.equal(limite.registrarFallo('admin').bloqueado, false);
    });

    it('arma el mensaje en minutos', () => {
        assert.equal(mensajeBloqueo(40), 'Demasiados intentos fallidos. Espera 1 minuto e intenta de nuevo.');
        assert.equal(mensajeBloqueo(900), 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.');
    });
});

// La ruta se prueba con una base simulada que solo conoce al usuario "admin"
const ADMIN = { id: 7, usuario: 'admin', nombre: 'Admin', email: null };
let hash;
const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};
simular('../../src/config/database', {
    query: async (sql, valores) => {
        if (sql.startsWith('SELECT * FROM administradores WHERE usuario')) {
            return [valores[0] === 'admin' ? [{ ...ADMIN, password: hash }] : []];
        }
        return [[]];
    }
});
simular('../../src/middleware/auth', {
    verifyToken: (req, res, next) => next(),
    checkNotAuthenticated: (req, res, next) => next()
});

const authRoutes = require('../../src/routes/authRoutes');

describe('POST /auth/login con límite de intentos', () => {
    let servidor;
    let url;

    before(async () => {
        hash = await bcrypt.hash('clave-buena', 4);
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { req.session = { save: (cb) => cb() }; next(); });
        app.use('/auth', authRoutes);
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/auth/login`;
    });

    after(() => servidor.close());
    beforeEach(() => authRoutes.limiteLogin.registros.clear());

    const entrar = async (usuario, password) => {
        const r = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usuario, password })
        });
        return { codigo: r.status, cuerpo: await r.json(), espera: r.headers.get('retry-after') };
    };

    it('rechaza campos vacíos sin contar un intento', async () => {
        const { codigo, cuerpo } = await entrar('admin', '');
        assert.equal(codigo, 400);
        assert.equal(cuerpo.error, 'La contraseña es requerida');
        assert.equal(authRoutes.limiteLogin.registros.size, 0);
    });

    it('entra con la contraseña correcta', async () => {
        const { codigo, cuerpo } = await entrar('admin', 'clave-buena');
        assert.equal(codigo, 200);
        assert.equal(cuerpo.success, true);
    });

    it('al quinto fallo bloquea, aunque después se ponga la contraseña correcta', async () => {
        for (let i = 0; i < 4; i++) assert.equal((await entrar('admin', 'mala')).codigo, 401);
        const quinto = await entrar('admin', 'mala');
        assert.equal(quinto.codigo, 429);
        assert.match(quinto.cuerpo.error, /Espera 15 minutos/);
        assert.equal(quinto.espera, '900');

        const buena = await entrar('admin', 'clave-buena');
        assert.equal(buena.codigo, 429);
    });

    it('un login correcto reinicia la cuenta de fallos', async () => {
        for (let i = 0; i < 4; i++) await entrar('admin', 'mala');
        assert.equal((await entrar('admin', 'clave-buena')).codigo, 200);
        for (let i = 0; i < 4; i++) assert.equal((await entrar('admin', 'mala')).codigo, 401);
    });

    it('también cuenta los fallos de usuarios que no existen', async () => {
        for (let i = 0; i < 4; i++) await entrar('nadie', 'x');
        assert.equal((await entrar('nadie', 'x')).codigo, 429);
        assert.equal((await entrar('admin', 'clave-buena')).codigo, 200);
    });
});
