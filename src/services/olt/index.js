const repositorios = require('../../repositories');
const { olt } = require('../../integraciones/olt');
const { enModoDemo } = require('../../config/contextoDemo');
const { OltService } = require('./OltService');

module.exports = new OltService({
    onuRepository: repositorios.onus,
    olt,
    enTransaccion: repositorios.enTransaccion,
    enModoDemo
});
