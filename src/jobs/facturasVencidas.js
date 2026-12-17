const facturacionService = require('../services/facturacionService');
const { ejecutarComo } = require('../config/contextoDemo');

const CADA_HORA = 60 * 60 * 1000;

async function revisarBase(demo) {
    const resultado = await ejecutarComo(demo, () => facturacionService.actualizarFacturasVencidas());
    if (resultado.vencidas || resultado.reabiertas) {
        console.log(`Facturas ${demo ? 'demo' : 'reales'}: ${resultado.vencidas} vencidas, ${resultado.reabiertas} vuelven a pendiente`);
    }
}

async function revisarFacturasVencidas() {
    try {
        await revisarBase(false);
        if (process.env.DEMO_DB_NAME) await revisarBase(true);
    } catch (error) {
        console.error('Error al revisar facturas vencidas:', error.message);
    }
}

// Se revisa al arrancar y luego cada hora; la consulta no hace nada si no hay cambios
function iniciarRevisionFacturasVencidas() {
    revisarFacturasVencidas();
    const temporizador = setInterval(revisarFacturasVencidas, CADA_HORA);
    temporizador.unref();
    return temporizador;
}

module.exports = { iniciarRevisionFacturasVencidas, revisarFacturasVencidas };
