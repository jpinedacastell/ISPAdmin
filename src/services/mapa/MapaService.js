// @ts-check
const { armarMapa, leerUbicacion, CENTRO_POR_DEFECTO, ESTADOS_MAPA } = require('../../domain/clientes/ubicacion');

class ErrorUbicacion extends Error {
    /** @param {string} mensaje @param {number} estado */
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

class MapaService {
    /** @param {{ mapaRepository: import('../../repositories/MapaRepository').MapaRepository }} deps */
    constructor({ mapaRepository }) {
        this.mapa = mapaRepository;
    }

    async datosDelMapa() {
        const filas = await this.mapa.clientesParaMapa();
        return { ...armarMapa(filas), centro: CENTRO_POR_DEFECTO, estados: ESTADOS_MAPA };
    }

    /**
     * @param {number} clienteId
     * @param {unknown} latitud
     * @param {unknown} longitud
     */
    async guardarUbicacion(clienteId, latitud, longitud) {
        const ubicacion = leerUbicacion(latitud, longitud);
        if ('error' in ubicacion) throw new ErrorUbicacion(ubicacion.error, 400);
        const guardado = await this.mapa.guardarUbicacion(clienteId, ubicacion.latitud, ubicacion.longitud);
        if (!guardado) throw new ErrorUbicacion('Cliente no encontrado', 404);
        return ubicacion;
    }
}

module.exports = { MapaService, ErrorUbicacion };
