const express = require('express');
const { verifyToken } = require('../middleware/auth');
const riesgoService = require('../services/riesgo');

const router = express.Router();

// Lista de cobro priorizada por el modelo de riesgo de atraso
router.get('/', verifyToken, async (req, res) => {
    try {
        const datos = await riesgoService.listaDeCobro();
        res.render('riesgo/index', { title: 'Riesgo de atraso', currentPage: 'riesgo', ...datos });
    } catch (error) {
        console.error('Error al calcular el riesgo de atraso:', error);
        req.flash('error_msg', 'No se pudo calcular el riesgo de atraso');
        res.redirect('/dashboard');
    }
});

module.exports = router;
