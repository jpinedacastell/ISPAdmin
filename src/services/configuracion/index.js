// Instancia única compartida por el middleware y las rutas, para que
// un cambio en la configuración limpie la misma caché que leen las vistas.
const { configuracionRepository } = require('../../repositories/ConfiguracionRepository');
const { enModoDemo } = require('../../config/contextoDemo');
const { ConfiguracionService } = require('./ConfiguracionService');

module.exports = new ConfiguracionService({
    configuracionRepository,
    claveCache: () => (enModoDemo() ? 'demo' : 'real')
});
