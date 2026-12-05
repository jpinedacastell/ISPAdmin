const repositorios = require('../../repositories');
const modelo = require('../../domain/riesgo/modelo-entrenado.json');
const { RiesgoService } = require('./RiesgoService');

module.exports = new RiesgoService({ riesgoRepository: repositorios.riesgo, modelo });
