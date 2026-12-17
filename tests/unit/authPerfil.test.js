const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const express = require('express');

// Las rutas se prueban sin base de datos real: el usuario viene en la sesión
const ADMIN = { id: 7, usuario: 'admin', nombre: 'Admin' };
let hashGuardado;
const consultas = [];
const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};
simular('../../src/config/database', {
    query: async (sql, valores) => {
        consultas.push({ sql, valores });
        if (sql.startsWith('SELECT id, usuario')) return [valores[0] === ADMIN.id ? [ADMIN] : []];
        if (sql.startsWith('SELECT password')) return [valores[0] === ADMIN.id ? [{ password: hashGuardado }] : []];
        return [{ affectedRows: 1 }];
    }
});
simular('../../src/middleware/auth', {
    verifyToken: (req, res, next) => next(),
    checkNotAuthenticated: (req, res, next) => next()
});

const authRoutes = require('../../src/routes/authRoutes');

describe('perfil y cambio de contraseña en /auth', () => {
    let servidor;
    let url;

    before(async () => {
        hashGuardado = await bcrypt.hash('clave-actual', 4);
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { req.session = { user: { id: ADMIN.id } }; next(); });
        app.use('/auth', authRoutes);
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/auth`;
    });

    after(() => servidor.close());

    const cambiar = async (cuerpo) => {
        const respuesta = await fetch(`${url}/cambiar-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cuerpo)
        });
        return { codigo: respuesta.status, cuerpo: await respuesta.json() };
    };

    it('el perfil usa el usuario de la sesión', async () => {
        const respuesta = await fetch(`${url}/perfil`);
        assert.equal(respuesta.status, 200);
        assert.deepEqual(await respuesta.json(), ADMIN);
    });

    it('rechaza una contraseña nueva de menos de 6 caracteres', async () => {
        const { codigo, cuerpo } = await cambiar({ passwordActual: 'clave-actual', passwordNuevo: '123' });
        assert.equal(codigo, 400);
        assert.equal(cuerpo.error, 'La nueva contraseña debe tener al menos 6 caracteres');
    });

    it('rechaza la contraseña actual incorrecta', async () => {
        const { codigo } = await cambiar({ passwordActual: 'otra', passwordNuevo: 'nueva-clave' });
        assert.equal(codigo, 401);
    });

    it('cambia la contraseña del usuario de la sesión', async () => {
        const { codigo } = await cambiar({ passwordActual: 'clave-actual', passwordNuevo: 'nueva-clave' });
        assert.equal(codigo, 200);
        const actualizacion = consultas.find((c) => c.sql.startsWith('UPDATE administradores'));
        assert.equal(actualizacion.valores[1], ADMIN.id);
        assert.ok(await bcrypt.compare('nueva-clave', actualizacion.valores[0]));
    });
});
