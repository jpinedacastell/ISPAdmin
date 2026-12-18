const repositorios = require('../../repositories');
const { mikrotik } = require('../../integraciones/mikrotik');
const { enModoDemo } = require('../../config/contextoDemo');
const { MikrotikService } = require('./MikrotikService');

module.exports = new MikrotikService({ mikrotikRepository: repositorios.mikrotik, mikrotik, enModoDemo });
