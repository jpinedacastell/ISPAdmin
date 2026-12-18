const express = require('express');
const { verifyToken } = require('../middleware/auth');
const { bloquearEnDemo } = require('../middleware/modoDemo');
const oltService = require('../services/olt');
const { ErrorOltServicio } = require('../services/olt/OltService');
const { ErrorOlt } = require('../integraciones/olt');

const router = express.Router();

// La cuenta demo nunca entra a la OLT real
router.use(verifyToken);

const idValido = (valor) => {
    const id = Number(valor);
    return Number.isInteger(id) && id > 0 ? id : null;
};
const nombreUsuario = (req) => req.session.user?.nombre || req.session.user?.usuario || null;

/** Responde JSON con el error que corresponda. */
const responderError = (res, error, accion) => {
    if (error instanceof ErrorOltServicio) return res.status(error.estado).json({ success: false, error: error.message });
    if (error instanceof ErrorOlt) return res.status(502).json({ success: false, error: error.message });
    console.error(`Error al ${accion}:`, error);
    return res.status(500).json({ success: false, error: `No se pudo ${accion}` });
};

// ONUs de la OLT con su estado, señal y cliente
router.get('/', bloquearEnDemo('/dashboard'), async (req, res) => {
    const vista = { title: 'OLT', currentPage: 'olt' };
    try {
        const datos = await oltService.panel({ fresco: req.query.actualizar === '1' });
        res.render('olt/index', { ...vista, ...datos, problema: null });
    } catch (error) {
        const conocido = error instanceof ErrorOltServicio || error instanceof ErrorOlt;
        if (!conocido) console.error('Error al leer la OLT:', error);
        res.render('olt/index', { ...vista, problema: conocido ? error.message : 'No se pudo leer la OLT' });
    }
});

// SN de ONUs conectadas a un puerto que todavía no están registradas
router.get('/nuevas', bloquearEnDemo(), async (req, res) => {
    try {
        res.json({ success: true, sns: await oltService.onusNuevas(String(req.query.pon || '')) });
    } catch (error) {
        responderError(res, error, 'buscar ONUs nuevas');
    }
});

router.get('/ip-sugerida', bloquearEnDemo(), async (req, res) => {
    try {
        res.json({ success: true, ip: await oltService.ipSugerida() });
    } catch (error) {
        responderError(res, error, 'buscar una IP libre');
    }
});

// Vincula una ONU que ya está en la OLT con un cliente
router.post('/vincular', bloquearEnDemo(), async (req, res) => {
    const clienteId = idValido(req.body?.clienteId);
    if (!clienteId) return res.status(400).json({ success: false, error: 'Elija el cliente' });
    try {
        res.json({ success: true, ...(await oltService.vincular(clienteId, req.body?.sn, nombreUsuario(req))) });
    } catch (error) {
        responderError(res, error, 'vincular la ONU');
    }
});

router.post('/clientes/:id/desvincular', bloquearEnDemo(), async (req, res) => {
    const clienteId = idValido(req.params.id);
    if (!clienteId) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        await oltService.desvincular(clienteId);
        res.json({ success: true });
    } catch (error) {
        responderError(res, error, 'quitar el vínculo');
    }
});

// ONU del cliente con su estado en vivo (para la ficha del cliente)
router.get('/clientes/:id', bloquearEnDemo(), async (req, res) => {
    const clienteId = idValido(req.params.id);
    if (!clienteId) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        res.json({ success: true, onu: await oltService.onuDelCliente(clienteId) });
    } catch (error) {
        responderError(res, error, 'leer la ONU del cliente');
    }
});

// Muestra los comandos del alta sin mandarlos
router.post('/alta/vista-previa', bloquearEnDemo(), async (req, res) => {
    try {
        res.json({ success: true, ...(await oltService.prepararAlta(req.body)) });
    } catch (error) {
        responderError(res, error, 'preparar el alta');
    }
});

// Registra la ONU en la OLT (solo si la escritura está habilitada)
router.post('/alta', bloquearEnDemo(), async (req, res) => {
    try {
        res.json({ success: true, ...(await oltService.registrarAlta(req.body, nombreUsuario(req))) });
    } catch (error) {
        responderError(res, error, 'registrar la ONU');
    }
});

module.exports = router;
