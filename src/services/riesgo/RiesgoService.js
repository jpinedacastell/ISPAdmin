// @ts-check

const { construirCaracteristicas, NOMBRES_CARACTERISTICAS } = require('../../domain/riesgo/caracteristicas');
const { predecirRiesgo, NIVEL } = require('../../domain/riesgo/modeloRiesgo');

const hoyISO = () => new Date().toISOString().slice(0, 10);

/**
 * Calcula, para cada cliente, la probabilidad de que su próxima factura
 * pase de 30 días de atraso, y arma la lista de cobro ordenada por riesgo.
 */
class RiesgoService {
    /**
     * @param {object} deps
     * @param {{ clientesConPlanVigente: () => Promise<any[]>, historialFacturas: () => Promise<any[]> }} deps.riesgoRepository
     * @param {import('../../domain/riesgo/modeloRiesgo').ModeloLogistico & { entrenadoCon?: object }} deps.modelo
     * @param {() => string} [deps.hoy]
     */
    constructor({ riesgoRepository, modelo, hoy = hoyISO }) {
        this.repo = riesgoRepository;
        this.modelo = modelo;
        this.hoy = hoy;
    }

    async listaDeCobro() {
        const fechaRef = this.hoy();
        const [clientes, facturas] = await Promise.all([this.repo.clientesConPlanVigente(), this.repo.historialFacturas()]);

        const porCliente = new Map();
        for (const f of facturas) {
            if (!porCliente.has(f.cliente_id)) porCliente.set(f.cliente_id, []);
            porCliente.get(f.cliente_id).push(f);
        }

        const lista = clientes.map((cliente) => {
            const propias = porCliente.get(cliente.id) ?? [];
            const historial = propias.map((f) => ({
                mesFacturado: f.mes_facturado, fechaVencimiento: f.fecha_vencimiento, fechaPago: f.fecha_pago ?? null
            }));
            const vencidas = propias.filter((f) => !f.fecha_pago && f.fecha_vencimiento < fechaRef);
            const actual = {
                mesFacturado: fechaRef,
                diaVencimiento: this.#diaVencimiento(propias),
                precioPlan: Number(cliente.precio),
                descuento: 0
            };
            const riesgo = predecirRiesgo(construirCaracteristicas(historial, actual, fechaRef), this.modelo);
            return {
                id: cliente.id,
                nombre: `${cliente.nombre} ${cliente.apellido}`.trim(),
                telefono: cliente.telefono,
                plan: cliente.plan,
                servicioActivo: Boolean(cliente.servicio_activo),
                facturasVencidas: vencidas.length,
                deudaVencida: vencidas.reduce((s, f) => s + Number(f.saldo), 0),
                ...riesgo
            };
        }).sort((a, b) => b.probabilidad - a.probabilidad);

        const resumen = Object.fromEntries(Object.values(NIVEL).map((n) => [n, lista.filter((c) => c.nivel === n).length]));
        const deudaRiesgoAlto = lista.filter((c) => c.nivel === NIVEL.ALTO).reduce((s, c) => s + c.deudaVencida, 0);
        return { fechaRef, lista, resumen, deudaRiesgoAlto, modelo: this.modelo.entrenadoCon };
    }

    // Día de vencimiento de la última factura; si es cliente nuevo, el promedio del entrenamiento
    #diaVencimiento(facturas) {
        const ultima = facturas.at(-1);
        if (ultima) return Number(ultima.fecha_vencimiento.slice(8, 10));
        return this.modelo.medias[NOMBRES_CARACTERISTICAS.indexOf('dia_vencimiento')];
    }
}

module.exports = { RiesgoService };
