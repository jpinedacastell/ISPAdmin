const express = require('express');
const repositorios = require('../repositories');

/**
 * Healthcheck público: indica si la app y la base de datos responden.
 * No expone datos de clientes ni de configuración.
 * @param {{ ping: () => Promise<void> }} saludRepository
 */
function crearHealthRouter(saludRepository) {
    const router = express.Router();

    router.get('/health', async (req, res) => {
        const inicio = Date.now();
        let baseDatos = 'ok';
        try {
            await saludRepository.ping();
        } catch (error) {
            baseDatos = 'error';
        }
        const ok = baseDatos === 'ok';
        res.set('Cache-Control', 'no-store');
        res.status(ok ? 200 : 503).json({
            status: ok ? 'ok' : 'degradado',
            servicio: 'ispadmin',
            baseDatos,
            latenciaMs: Date.now() - inicio,
            uptimeSeg: Math.round(process.uptime()),
            fecha: new Date().toISOString()
        });
    });

    return router;
}

module.exports = crearHealthRouter(repositorios.salud);
module.exports.crearHealthRouter = crearHealthRouter;
