const express = require('express');
const { verifyToken } = require('../middleware/auth');
const { bloquearEnDemo } = require('../middleware/modoDemo');
const mikrotikService = require('../services/mikrotik');
const { ErrorMikrotikServicio } = require('../services/mikrotik/MikrotikService');
const { ErrorMikrotik } = require('../integraciones/mikrotik');

const router = express.Router();
router.use(verifyToken);

const idValido = (valor) => {
    const id = Number(valor);
    return Number.isInteger(id) && id > 0 ? id : null;
};
const conocido = (error) => error instanceof ErrorMikrotikServicio || error instanceof ErrorMikrotik;

const responderError = (res, error, accion) => {
    if (error instanceof ErrorMikrotikServicio) return res.status(error.estado).json({ success: false, error: error.message });
    if (error instanceof ErrorMikrotik) return res.status(502).json({ success: false, error: error.message });
    console.error(`Error al ${accion}:`, error);
    return res.status(500).json({ success: false, error: `No se pudo ${accion}` });
};

// Colas del MikroTik unidas con los clientes por su IP
router.get('/', bloquearEnDemo('/dashboard'), async (req, res) => {
    const vista = { title: 'MikroTik', currentPage: 'mikrotik' };
    try {
        const datos = await mikrotikService.panel({ fresco: req.query.actualizar === '1' });
        res.render('mikrotik/index', { ...vista, ...datos, problema: null });
    } catch (error) {
        if (!conocido(error)) console.error('Error al leer el MikroTik:', error);
        res.render('mikrotik/index', { ...vista, problema: conocido(error) ? error.message : 'No se pudo leer el MikroTik' });
    }
});

// Guarda en el cliente la IP de una cola
router.post('/clientes/:id/ip', bloquearEnDemo(), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        res.json({ success: true, ...(await mikrotikService.unirCliente(id, req.body?.ip)) });
    } catch (error) {
        responderError(res, error, 'guardar la IP');
    }
});

router.post('/clientes/:id/quitar-ip', bloquearEnDemo(), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        await mikrotikService.quitarIp(id);
        res.json({ success: true });
    } catch (error) {
        responderError(res, error, 'quitar la IP');
    }
});

// Ping desde el MikroTik hasta el equipo del cliente
router.post('/clientes/:id/ping', bloquearEnDemo(), async (req, res) => {
    const id = idValido(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        res.json({ success: true, ...(await mikrotikService.ping(id)) });
    } catch (error) {
        responderError(res, error, 'hacer ping');
    }
});

module.exports = router;
