const repositorios = require('../../repositories');
const { mikrotik } = require('../../integraciones/mikrotik');
const { enModoDemo, ejecutarComo } = require('../../config/contextoDemo');
const oltService = require('../olt');
const configuracionService = require('../configuracion');
const { MedicionService } = require('./MedicionService');

module.exports = new MedicionService({
    medicionRepository: repositorios.mediciones,
    oltService,
    mikrotik,
    enModoDemo,
    ejecutarComo,
    capacidadEnlace: async () => (await configuracionService.obtener()).enlaceMbps ?? null
});
