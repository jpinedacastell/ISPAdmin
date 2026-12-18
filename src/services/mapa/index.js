const repositorios = require('../../repositories');
const { MapaService } = require('./MapaService');

module.exports = new MapaService({ mapaRepository: repositorios.mapa });
