const repositorios = require('../../repositories');
const facturacionService = require('../facturacionService');
const { ClienteService } = require('./ClienteService');

module.exports = new ClienteService({
    clienteRepository: repositorios.clientes,
    planRepository: repositorios.planes,
    movimientoRepository: repositorios.movimientos,
    enTransaccion: repositorios.enTransaccion,
    asegurarEsquemaFacturas: () => facturacionService.ensureAbonosSchema()
});
