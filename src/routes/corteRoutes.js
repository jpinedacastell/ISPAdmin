const express = require('express');
const { verifyToken } = require('../middleware/auth');
const corteService = require('../services/cortes');
const { ErrorCorte } = require('../services/cortes/CorteService');

const router = express.Router();

// Lista de clientes por cortar, por reconectar y ya cortados
router.get('/', verifyToken, async (req, res) => {
    try {
        const datos = await corteService.listaDeCortes();
        res.render('cortes/index', { title: 'Cortes y reconexiones', currentPage: 'cortes', ...datos });
    } catch (error) {
        console.error('Error al armar la lista de cortes:', error);
        req.flash('error_msg', 'No se pudo cargar la lista de cortes');
        res.redirect('/dashboard');
    }
});

const idValido = (valor) => {
    const id = Number(valor);
    return Number.isInteger(id) && id > 0 ? id : null;
};

const responderCambio = (accion) => async (req, res) => {
    const id = idValido(req.params.clienteId);
    if (!id) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        const resultado = await corteService[accion](id, req.session.user, req.body?.motivo);
        res.json({ success: true, ...resultado });
    } catch (error) {
        if (error instanceof ErrorCorte) {
            return res.status(error.estado).json({ success: false, error: error.message });
        }
        console.error(`Error al ${accion} el servicio:`, error);
        res.status(500).json({ success: false, error: 'No se pudo guardar el cambio' });
    }
};

router.post('/:clienteId/cortar', verifyToken, responderCambio('cortar'));
router.post('/:clienteId/reconectar', verifyToken, responderCambio('reconectar'));

module.exports = router;
