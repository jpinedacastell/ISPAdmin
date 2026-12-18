const repositorios = require('../../repositories');
const { CorteService } = require('./CorteService');

module.exports = new CorteService({
    corteRepository: repositorios.cortes,
    enTransaccion: repositorios.enTransaccion
});
