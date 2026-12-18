const express = require('express');
const { ejecutarComo } = require('../config/contextoDemo');
const clienteService = require('../services/clientes');
const configuracionService = require('../services/configuracion');

const router = express.Router();

// El enlace es la única llave: que no quede en caché, en buscadores ni en el Referer
const sinRastro = (req, res, next) => {
    res.set({
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'Referrer-Policy': 'no-referrer'
    });
    next();
};

// Busca el token en la base real y, si no está, en la demo
async function buscarConsulta(token) {
    const real = await clienteService.consultaPublica(token);
    if (real) return { consulta: real, demo: false };
    if (!process.env.DEMO_DB_NAME) return null;
    const demo = await ejecutarComo(true, () => clienteService.consultaPublica(token));
    return demo ? { consulta: demo, demo: true } : null;
}

// GET /consulta/:token - Saldo del cliente, sin iniciar sesión
router.get('/:token', sinRastro, async (req, res) => {
    try {
        const encontrado = await buscarConsulta(req.params.token);
        if (!encontrado) {
            return res.status(404).render('consulta/saldo', { consulta: null, demo: false });
        }
        if (encontrado.demo) {
            res.locals.sistema = await ejecutarComo(true, () => configuracionService.obtener());
        }
        res.render('consulta/saldo', encontrado);
    } catch (error) {
        console.error('Error en la consulta de saldo:', error);
        res.status(500).render('consulta/saldo', { consulta: null, demo: false, error: true });
    }
});

module.exports = router;
