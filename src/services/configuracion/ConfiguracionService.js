// @ts-check

const { CONFIG_POR_DEFECTO } = require('../../domain/configuracion/configuracionSistema');

const TABLA_NO_EXISTE = 'ER_NO_SUCH_TABLE';

// La configuración se lee en cada página, así que se guarda en memoria
// y se vuelve a leer de la BD solo después de un cambio.
class ConfiguracionService {
    /**
     * @param {object} deps
     * @param {import('../../repositories/ConfiguracionRepository').ConfiguracionRepository} deps.configuracionRepository
     * @param {() => string} [deps.claveCache] separa la caché de la base real y la demo
     */
    constructor({ configuracionRepository, claveCache = () => 'real' }) {
        this.repo = configuracionRepository;
        this.claveCache = claveCache;
        /** @type {Map<string, import('../../repositories/ConfiguracionRepository').ConfigSistema>} */
        this.cache = new Map();
    }

    async obtener() {
        const clave = this.claveCache();
        const guardada = this.cache.get(clave);
        if (guardada) return guardada;

        try {
            const config = (await this.repo.obtenerSistema()) ?? CONFIG_POR_DEFECTO;
            this.cache.set(clave, config);
            return config;
        } catch (error) {
            // Antes de correr la migración 007 se usan los valores de siempre
            if (/** @type {any} */ (error).code !== TABLA_NO_EXISTE) throw error;
            return CONFIG_POR_DEFECTO;
        }
    }

    /** @param {{ nombreSistema: string }} datos */
    async guardarGeneral(datos) {
        await this.repo.guardarGeneral(datos);
        this.cache.delete(this.claveCache());
    }

    /** @param {string} logoUrl */
    async guardarLogo(logoUrl) {
        await this.repo.guardarLogo(logoUrl);
        this.cache.delete(this.claveCache());
    }

    /** @param {import('../../repositories/ConfiguracionRepository').ConfigSistema['empresa']} empresa */
    async guardarEmpresa(empresa) {
        await this.repo.guardarEmpresa(empresa);
        this.cache.delete(this.claveCache());
    }

    /** @param {boolean} habilitados */
    async guardarCortesHabilitados(habilitados) {
        await this.repo.guardarCortesHabilitados(habilitados);
        this.cache.delete(this.claveCache());
    }

    /** @param {number | null} mbps */
    async guardarEnlace(mbps) {
        await this.repo.guardarEnlace(mbps);
        this.cache.delete(this.claveCache());
    }

    obtenerFacturacion() {
        return this.repo.obtenerFacturacion();
    }

    /** @param {{ diaGeneracion: number, diasVencimiento: number, prefijoFactura: string }} datos */
    guardarFacturacion(datos) {
        return this.repo.guardarFacturacion(datos);
    }
}

module.exports = { ConfiguracionService };
