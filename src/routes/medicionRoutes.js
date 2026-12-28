const express = require('express');
const { verifyToken } = require('../middleware/auth');
const { bloquearEnDemo } = require('../middleware/modoDemo');
const medicionService = require('../services/mediciones');
const { ErrorMedicionServicio } = require('../services/mediciones/MedicionService');

const router = express.Router();

router.use(verifyToken);

// Señal, velocidad y consumo de un cliente para las gráficas de su ficha
router.get('/clientes/:id', bloquearEnDemo(), async (req, res) => {
    const clienteId = Number(req.params.id);
    if (!Number.isInteger(clienteId) || clienteId <= 0) {
        return res.status(400).json({ success: false, error: 'Cliente no válido' });
    }
    try {
        res.json({ success: true, ...(await medicionService.graficas(clienteId, req.query.rango)) });
    } catch (error) {
        if (error instanceof ErrorMedicionServicio) return res.status(error.estado).json({ success: false, error: error.message });
        console.error('Error al leer las mediciones:', error);
        res.status(500).json({ success: false, error: 'No se pudieron leer las mediciones' });
    }
});

// Tráfico total de la red para el dashboard
router.get('/red', bloquearEnDemo(), async (req, res) => {
    try {
        res.json({ success: true, ...(await medicionService.red(req.query.rango)) });
    } catch (error) {
        if (error instanceof ErrorMedicionServicio) return res.status(error.estado).json({ success: false, error: error.message });
        console.error('Error al leer el tráfico de la red:', error);
        res.status(500).json({ success: false, error: 'No se pudo leer el tráfico de la red' });
    }
});

module.exports = router;
