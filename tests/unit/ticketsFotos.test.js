const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

// La ruta se prueba sin base de datos ni sesión real
const comentarios = [];
let falloBase = false;
const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};
simular('../../src/config/database', {
    query: async (sql, valores) => {
        if (falloBase) throw new Error('base caída');
        comentarios.push(valores);
        return [[]];
    }
});
simular('../../src/middleware/auth', { verifyToken: (req, res, next) => next() });

const ticketsRoutes = require('../../src/routes/ticketsRoutes');

const CARPETA_FOTOS = path.join(__dirname, '../../public/uploads/tickets');
const TICKET = 990001;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const fotosDelTicket = () => fs.readdirSync(CARPETA_FOTOS).filter((f) => f.startsWith(`ticket-${TICKET}-`));

describe('fotos en los comentarios de tickets', () => {
    let servidor;
    let url;
    let usuario = { id: 1 };

    before(async () => {
        const app = express();
        app.use((req, res, next) => { req.session = { user: usuario }; next(); });
        app.use(require('../../src/middleware/modoDemo').usarBaseSegunSesion);
        app.use('/tickets', ticketsRoutes);
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/tickets/${TICKET}/comentarios`;
    });

    after(() => {
        servidor.close();
        for (const f of fotosDelTicket()) fs.unlinkSync(path.join(CARPETA_FOTOS, f));
    });

    const enviar = async (foto) => {
        const formulario = new FormData();
        formulario.append('comentario', 'prueba');
        if (foto) formulario.append('foto', new Blob([foto.datos], { type: foto.tipo }), foto.nombre);
        const respuesta = await fetch(url, { method: 'POST', body: formulario });
        return { codigo: respuesta.status, cuerpo: await respuesta.json() };
    };

    it('la carpeta de fotos existe aunque no venga en el repositorio', () => {
        assert.ok(fs.statSync(CARPETA_FOTOS).isDirectory());
    });

    it('guarda la foto con la extensión según su tipo', async () => {
        const { codigo } = await enviar({ datos: PNG, tipo: 'image/png', nombre: 'foto.html' });
        assert.equal(codigo, 200);
        const fotoUrl = comentarios.at(-1)[3];
        assert.match(fotoUrl, new RegExp(`^/uploads/tickets/ticket-${TICKET}-\\d+\\.png$`));
        assert.ok(fs.existsSync(path.join(CARPETA_FOTOS, path.basename(fotoUrl))));
    });

    it('rechaza archivos que no son imágenes', async () => {
        const antes = fotosDelTicket().length;
        const { codigo, cuerpo } = await enviar({ datos: '<script>alert(1)</script>', tipo: 'text/html', nombre: 'x.html' });
        assert.equal(codigo, 400);
        assert.equal(cuerpo.error, 'Solo se aceptan fotos PNG, JPG o WEBP.');
        assert.equal(fotosDelTicket().length, antes);
    });

    it('rechaza fotos de más de 5 MB sin dejarlas en el disco', async () => {
        const antes = fotosDelTicket().length;
        const { codigo, cuerpo } = await enviar({ datos: Buffer.alloc(6 * 1024 * 1024), tipo: 'image/jpeg', nombre: 'grande.jpg' });
        assert.equal(codigo, 400);
        assert.match(cuerpo.error, /5 MB/);
        assert.equal(fotosDelTicket().length, antes);
    });

    it('borra la foto si el comentario no se pudo guardar', async () => {
        const antes = fotosDelTicket().length;
        falloBase = true;
        try {
            const { codigo } = await enviar({ datos: PNG, tipo: 'image/png', nombre: 'foto.png' });
            assert.equal(codigo, 500);
        } finally {
            falloBase = false;
        }
        await new Promise((listo) => { setTimeout(listo, 50); });
        assert.equal(fotosDelTicket().length, antes);
    });

    it('el comentario sin foto se guarda con foto_url vacía', async () => {
        const { codigo } = await enviar(null);
        assert.equal(codigo, 200);
        assert.equal(comentarios.at(-1)[3], null);
    });

    it('la cuenta demo puede comentar pero no subir fotos', async () => {
        usuario = { id: 2, demo: true };
        try {
            const { codigo } = await enviar({ datos: PNG, tipo: 'image/png', nombre: 'foto.png' });
            assert.equal(codigo, 403);
        } finally {
            usuario = { id: 1 };
        }
    });
});
