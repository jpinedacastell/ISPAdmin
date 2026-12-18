// @ts-check
const { clasificarCortes } = require('../../domain/clientes/cortes');

const MOTIVO_MAX = 255;

class ErrorCorte extends Error {
    /** @param {string} mensaje @param {number} estado */
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

const hoyEnHonduras = (fecha = new Date()) => fecha.toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' });

const limpiarMotivo = (motivo) => {
    const texto = String(motivo ?? '').trim();
    return texto ? texto.slice(0, MOTIVO_MAX) : null;
};

// Por ahora cortar y reconectar solo cambia el estado en ISPAdmin y deja el
// historial; el corte en el equipo lo hace el técnico.
class CorteService {
    /**
     * @param {object} deps
     * @param {import('../../repositories/CorteRepository').CorteRepository} deps.corteRepository
     * @param {<T>(trabajo: (repos: any) => Promise<T>) => Promise<T>} deps.enTransaccion
     * @param {() => Date} [deps.ahora]
     */
    constructor({ corteRepository, enTransaccion, ahora = () => new Date() }) {
        this.cortes = corteRepository;
        this.enTransaccion = enTransaccion;
        this.ahora = ahora;
    }

    async listaDeCortes() {
        const hoy = hoyEnHonduras(this.ahora());
        const [diasGracia, clientes, historial] = await Promise.all([
            this.cortes.diasGracia(),
            this.cortes.clientesConDeuda(hoy),
            this.cortes.historial({ limite: 20 })
        ]);
        return { hoy, diasGracia, historial, ...clasificarCortes({ clientes, hoy, diasGracia }) };
    }

    historialDe(clienteId) {
        return this.cortes.historial({ clienteId, limite: 50 });
    }

    /**
     * @param {number} clienteId
     * @param {{ id?: number, nombre?: string, usuario?: string } | undefined} usuario
     * @param {string} [motivo]
     */
    cortar(clienteId, usuario, motivo) {
        return this.#cambiar(clienteId, usuario, {
            accion: 'corte',
            servicio: 'cortado',
            motivo: limpiarMotivo(motivo) ?? 'Falta de pago',
            yaEsta: 'El servicio de este cliente ya está cortado'
        });
    }

    /**
     * @param {number} clienteId
     * @param {{ id?: number, nombre?: string, usuario?: string } | undefined} usuario
     * @param {string} [motivo]
     */
    reconectar(clienteId, usuario, motivo) {
        return this.#cambiar(clienteId, usuario, {
            accion: 'reconexion',
            servicio: 'activo',
            motivo: limpiarMotivo(motivo),
            yaEsta: 'El servicio de este cliente ya está activo'
        });
    }

    async #cambiar(clienteId, usuario, { accion, servicio, motivo, yaEsta }) {
        const hoy = hoyEnHonduras(this.ahora());
        return this.enTransaccion(async ({ cortes }) => {
            const cliente = await cortes.servicioDe(clienteId);
            if (!cliente) throw new ErrorCorte('Cliente no encontrado', 404);
            if (cliente.servicio === servicio) throw new ErrorCorte(yaEsta, 409);

            const deuda = await cortes.deudaVencida(clienteId, hoy);
            await cortes.cambiarServicio(clienteId, servicio);
            await cortes.registrar({
                clienteId,
                accion,
                motivo,
                deuda,
                usuarioId: usuario?.id ?? null,
                usuarioNombre: usuario?.nombre || usuario?.usuario || null
            });
            return { cliente: `${cliente.nombre} ${cliente.apellido}`, servicio, deuda };
        });
    }
}

module.exports = { CorteService, ErrorCorte, hoyEnHonduras };
