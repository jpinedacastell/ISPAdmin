const express = require('express');
const { verifyToken } = require('../middleware/auth');
const mapaService = require('../services/mapa');
const { ErrorUbicacion } = require('../services/mapa/MapaService');

const router = express.Router();

// Mapa con todos los clientes ubicados, por color según cómo van con sus pagos
router.get('/', verifyToken, async (req, res) => {
    try {
        const datos = await mapaService.datosDelMapa();
        res.render('mapa/index', { title: 'Mapa de clientes', currentPage: 'mapa', ...datos });
    } catch (error) {
        console.error('Error al cargar el mapa:', error);
        req.flash('error_msg', 'No se pudo cargar el mapa de clientes');
        res.redirect('/dashboard');
    }
});

// Guarda o borra (latitud y longitud vacías) la ubicación de un cliente
router.post('/clientes/:id/ubicacion', verifyToken, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: 'Cliente no válido' });
    try {
        const ubicacion = await mapaService.guardarUbicacion(id, req.body?.latitud, req.body?.longitud);
        res.json({ success: true, ...ubicacion });
    } catch (error) {
        if (error instanceof ErrorUbicacion) return res.status(error.estado).json({ success: false, error: error.message });
        console.error('Error al guardar la ubicación:', error);
        res.status(500).json({ success: false, error: 'No se pudo guardar la ubicación' });
    }
});

module.exports = router;
