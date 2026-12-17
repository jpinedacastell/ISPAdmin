const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

// La ruta se prueba sin base de datos: el servicio de facturación se simula
const pagos = [];
let falloPago = false;
const simular = (modulo, exportaciones) => {
    const archivo = require.resolve(modulo);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
};
simular('../../src/services/facturacionService', {
    registrarPagoFactura: async (id, usuario, pago) => {
        if (falloPago) throw new Error('base caída');
        pagos.push({ id, pago });
        return { success: true, message: 'ok', data: {} };
    },
    existeComprobante: async (archivo) => pagos.some((p) => p.pago.comprobante_archivo === archivo)
});
simular('../../src/middleware/auth', { verifyToken: (req, res, next) => next() });

const facturacionRoutes = require('../../src/routes/facturacionRoutes');

const CARPETA = path.join(__dirname, '../../uploads/comprobantes');
const FACTURA = 990002;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const archivosDeLaFactura = () => fs.readdirSync(CARPETA).filter((f) => f.startsWith(`factura-${FACTURA}-`));

describe('comprobantes de transferencia en los pagos', () => {
    let servidor;
    let url;
    let usuario = { id: 1, nombre: 'Admin' };

    before(async () => {
        const app = express();
        app.use((req, res, next) => { req.session = { user: usuario }; next(); });
        app.use(require('../../src/middleware/modoDemo').usarBaseSegunSesion);
        app.use('/facturacion', facturacionRoutes);
        servidor = app.listen(0);
        await new Promise((listo) => { servidor.once('listening', listo); });
        url = `http://127.0.0.1:${servidor.address().port}/facturacion`;
    });

    after(() => {
        servidor.close();
        for (const f of archivosDeLaFactura()) fs.unlinkSync(path.join(CARPETA, f));
    });

    const pagar = async (archivo) => {
        const formulario = new FormData();
        formulario.append('metodo_pago', 'Transferencia');
        formulario.append('monto_recibido', '100');
        if (archivo) formulario.append('comprobante', new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
        const respuesta = await fetch(`${url}/${FACTURA}/pago`, { method: 'POST', body: formulario });
        return { codigo: respuesta.status, cuerpo: await respuesta.json() };
    };

    it('la carpeta de comprobantes existe y queda fuera de public/', () => {
        assert.ok(fs.statSync(CARPETA).isDirectory());
        assert.ok(!CARPETA.includes(`${path.sep}public${path.sep}`));
    });

    it('guarda el comprobante con un nombre aleatorio y la extensión según su tipo', async () => {
        const { codigo } = await pagar({ datos: PNG, tipo: 'image/png', nombre: 'mi banco.html' });
        assert.equal(codigo, 200);
        const archivo = pagos.at(-1).pago.comprobante_archivo;
        assert.match(archivo, new RegExp(`^factura-${FACTURA}-[a-f0-9]{16}\\.png$`));
        assert.ok(fs.existsSync(path.join(CARPETA, archivo)));
    });

    it('el pago sin comprobante sigue funcionando', async () => {
        const { codigo } = await pagar(null);
        assert.equal(codigo, 200);
        assert.equal(pagos.at(-1).pago.comprobante_archivo, null);
    });

    it('rechaza archivos que no son foto ni PDF', async () => {
        const antes = archivosDeLaFactura().length;
        const { codigo, cuerpo } = await pagar({ datos: '<script>x</script>', tipo: 'text/html', nombre: 'x.html' });
        assert.equal(codigo, 400);
        assert.equal(cuerpo.error, 'El comprobante debe ser una foto (PNG, JPG o WEBP) o un PDF.');
        assert.equal(archivosDeLaFactura().length, antes);
    });

    it('borra el comprobante si el pago no se pudo guardar', async () => {
        const antes = archivosDeLaFactura().length;
        falloPago = true;
        const { codigo } = await pagar({ datos: PNG, tipo: 'image/png', nombre: 'c.png' });
        falloPago = false;
        assert.equal(codigo, 500);
        await new Promise((listo) => setTimeout(listo, 50));
        assert.equal(archivosDeLaFactura().length, antes);
    });

    it('muestra un comprobante registrado y rechaza nombres inventados', async () => {
        const archivo = pagos.find((p) => p.pago.comprobante_archivo).pago.comprobante_archivo;
        const bien = await fetch(`${url}/comprobantes/${archivo}`);
        assert.equal(bien.status, 200);
        assert.equal(bien.headers.get('content-type'), 'image/png');
        assert.equal((await fetch(`${url}/comprobantes/factura-${FACTURA}-0000000000000000.png`)).status, 404);
        assert.equal((await fetch(`${url}/comprobantes/..%2F..%2F.env`)).status, 404);
    });

    it('la cuenta demo no puede subir comprobantes', async () => {
        usuario = { id: 1, nombre: 'Demo', demo: true };
        const { codigo, cuerpo } = await pagar({ datos: PNG, tipo: 'image/png', nombre: 'c.png' });
        usuario = { id: 1, nombre: 'Admin' };
        assert.equal(codigo, 403);
        assert.equal(cuerpo.error, 'La cuenta demo no permite subir comprobantes.');
    });
});
