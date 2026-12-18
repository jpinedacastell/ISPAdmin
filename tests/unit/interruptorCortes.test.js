const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { ConfiguracionService } = require('../../src/services/configuracion/ConfiguracionService');
const { ConfiguracionRepository } = require('../../src/repositories/ConfiguracionRepository');
const { CONFIG_POR_DEFECTO } = require('../../src/domain/configuracion/configuracionSistema');

const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};

describe('interruptor de cortes en la configuración', () => {
    it('empieza apagado', () => {
        assert.equal(CONFIG_POR_DEFECTO.cortesHabilitados, false);
    });

    it('sin la columna (antes de la migración 014) se lee como apagado', async () => {
        const repo = new ConfiguracionRepository({ query: async () => [[{ nombre_sistema: 'ISP', logo_url: '/x.png' }]] });
        assert.equal((await repo.obtenerSistema()).cortesHabilitados, false);
        const encendido = new ConfiguracionRepository({ query: async () => [[{ nombre_sistema: 'ISP', cortes_habilitados: 1 }]] });
        assert.equal((await encendido.obtenerSistema()).cortesHabilitados, true);
    });

    it('al guardar se borra la caché para que el menú cambie enseguida', async () => {
        let habilitado = false;
        let lecturas = 0;
        const servicio = new ConfiguracionService({
            configuracionRepository: {
                obtenerSistema: async () => { lecturas += 1; return { cortesHabilitados: habilitado }; },
                guardarCortesHabilitados: async (valor) => { habilitado = valor; }
            }
        });
        assert.equal((await servicio.obtener()).cortesHabilitados, false);
        await servicio.obtener();
        assert.equal(lecturas, 1);
        await servicio.guardarCortesHabilitados(true);
        assert.equal((await servicio.obtener()).cortesHabilitados, true);
        assert.equal(lecturas, 2);
    });
});

describe('rutas de /cortes según el interruptor', () => {
    let servidor;
    let url;
    let encendido = false;
    const cambios = [];

    before(async () => {
        simular('../../src/middleware/auth', { verifyToken: (req, res, next) => next() });
        simular('../../src/services/cortes', {
            listaDeCortes: async () => ({
                hoy: '2026-12-18', diasGracia: 5, historial: [], porCortar: [], porReconectar: [], cortados: [],
                resumen: { porCortar: 0, porReconectar: 0, cortados: 0, deudaPorCortar: 0 }
            }),
            cortar: async (id) => { cambios.push(['cortar', id]); return { cliente: 'Ana López', servicio: 'cortado', deuda: 0 }; },
            reconectar: async (id) => { cambios.push(['reconectar', id]); return { cliente: 'Ana López', servicio: 'activo', deuda: 0 }; }
        });

        const app = express();
        app.set('view engine', 'ejs');
        app.set('views', path.join(__dirname, '../../src/views'));
        app.use(express.json());
        app.use((req, res, next) => {
            req.session = { user: { id: 1, nombre: 'Admin' } };
            res.locals.sistema = { ...CONFIG_POR_DEFECTO, cortesHabilitados: encendido };
            res.locals.csrfToken = 'x';
            res.locals.user = req.session.user;
            res.locals.currentPage = '';
            res.locals.success_msg = [];
            res.locals.error_msg = [];
            res.locals.error = [];
            next();
        });
        app.use('/cortes', require('../../src/routes/corteRoutes'));
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/cortes`;
    });

    after(() => servidor.close());

    const cortar = () => fetch(`${url}/5/cortar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

    it('apagado: la página lo avisa, el menú no muestra Cortes y no se puede cortar', async () => {
        encendido = false;
        const pagina = await (await fetch(url)).text();
        assert.match(pagina, /La función de cortes está desactivada/);
        assert.ok(!pagina.includes('href="/cortes"'), 'el menú no debía tener el enlace a Cortes');

        const r = await cortar();
        assert.equal(r.status, 403);
        assert.match((await r.json()).error, /desactivada/);
        assert.equal(cambios.length, 0);
    });

    it('encendido: muestra la lista, el enlace en el menú y deja cortar', async () => {
        encendido = true;
        const pagina = await (await fetch(url)).text();
        assert.match(pagina, /Un cliente entra a la lista de corte/);
        assert.ok(pagina.includes('href="/cortes"'));

        const r = await cortar();
        assert.equal(r.status, 200);
        assert.deepEqual(cambios, [['cortar', 5]]);
    });
});
