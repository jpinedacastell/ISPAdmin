// @ts-check
const {
    RANGOS, rangoValido, armarMediciones, prepararSerie, prepararConsumo, resumirGraficas,
    inicioDelMes, calcularDisponibilidad, prepararRed
} = require('../../domain/mediciones/mediciones');

class ErrorMedicionServicio extends Error {
    /** @param {string} mensaje @param {number} estado */
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

const CADA_5_MINUTOS = 5 * 60 * 1000;
const CADA_DIA = 24 * 60 * 60 * 1000;
// Las mediciones se guardan 90 días
const DIAS_GUARDADOS = 90;

class MedicionService {
    /**
     * @param {{ medicionRepository: import('../../repositories/MedicionRepository').MedicionRepository,
     *           oltService: any, mikrotik: any, enModoDemo: () => boolean,
     *           ejecutarComo: (demo: boolean, fn: () => Promise<any>) => Promise<any>,
     *           capacidadEnlace?: () => Promise<number | null>, ahora?: () => Date }} deps
     */
    constructor({ medicionRepository, oltService, mikrotik, enModoDemo, ejecutarComo, capacidadEnlace = async () => null, ahora = () => new Date() }) {
        this.capacidadEnlace = capacidadEnlace;
        this.repo = medicionRepository;
        this.oltService = oltService;
        this.mikrotik = mikrotik;
        this.enModoDemo = enModoDemo;
        this.ejecutarComo = ejecutarComo;
        this.ahora = ahora;
        this.midiendo = false;
    }

    /** Hay de dónde medir: la OLT o el MikroTik. */
    configurado() {
        return Boolean(this.oltService.olt.configurada() || this.mikrotik.configurado());
    }

    /** Lee la OLT y el MikroTik y guarda una medición por cliente. */
    async medir() {
        if (this.midiendo) return { guardadas: 0 };
        this.midiendo = true;
        try {
            // Siempre sobre la base real: la cuenta demo no tiene equipos
            return await this.ejecutarComo(false, async () => {
                const clientes = await this.repo.clientesParaMedir();
                if (!clientes.length) return { guardadas: 0 };

                let snmp = null;
                if (this.oltService.olt.configurada() && clientes.some((c) => c.pon)) {
                    try {
                        snmp = (await this.oltService.leerOlt()).snmp;
                    } catch (error) {
                        console.error('Mediciones: no se pudo leer la OLT:', /** @type {Error} */ (error).message);
                    }
                }
                let colas = null;
                if (this.mikrotik.configurado() && clientes.some((c) => c.ip)) {
                    try {
                        colas = await this.mikrotik.leerTrafico();
                    } catch (error) {
                        console.error('Mediciones: no se pudo leer el MikroTik:', /** @type {Error} */ (error).message);
                    }
                }
                if (!snmp && !colas) return { guardadas: 0 };

                const anteriores = colas ? await this.repo.ultimosContadores() : new Map();
                const filas = armarMediciones({ clientes, snmp, colas, anteriores, ahora: this.ahora() });
                await this.repo.guardar(filas);
                return { guardadas: filas.length };
            });
        } finally {
            this.midiendo = false;
        }
    }

    async borrarAntiguas() {
        return this.ejecutarComo(false, () => this.repo.borrarAnteriores(DIAS_GUARDADOS));
    }

    /**
     * Mide cada 5 minutos y borra lo viejo una vez al día. Devuelve una función para detenerlo.
     */
    mantenerMidiendo(cadaMs = CADA_5_MINUTOS) {
        if (!this.configurado()) return () => {};
        const medir = () => this.medir().catch((error) => {
            console.error('No se pudieron guardar las mediciones:', error.message);
        });
        const limpiar = () => this.borrarAntiguas().catch((error) => {
            console.error('No se pudieron borrar las mediciones viejas:', error.message);
        });
        // La primera medición espera a que la OLT termine su primera lectura
        const inicio = setTimeout(() => { medir(); limpiar(); }, 60 * 1000);
        const reloj = setInterval(medir, cadaMs);
        const limpieza = setInterval(limpiar, CADA_DIA);
        [inicio, reloj, limpieza].forEach((t) => t.unref());
        return () => { clearTimeout(inicio); clearInterval(reloj); clearInterval(limpieza); };
    }

    /**
     * Tráfico total de la red (suma de todos los clientes) para el dashboard.
     * @param {unknown} rangoPedido
     */
    async red(rangoPedido) {
        if (this.enModoDemo()) throw new ErrorMedicionServicio('El tráfico de la red no está disponible en la cuenta demo.', 403);
        const rango = rangoValido(rangoPedido);
        const { horas, segundosPorPunto } = RANGOS[rango];
        const hasta = this.ahora();
        const desde = new Date(hasta.getTime() - horas * 60 * 60 * 1000);
        const [puntos, capacidadMbps, clientes] = await Promise.all([
            this.repo.traficoRed(desde, segundosPorPunto),
            this.capacidadEnlace(),
            this.repo.clientesEnUltimaMedicion()
        ]);
        return {
            rango,
            hayDatos: puntos.length > 0,
            capacidadMbps,
            clientes,
            ...prepararRed(puntos, { desde, hasta, segundosPorPunto }, capacidadMbps)
        };
    }

    /**
     * Datos para las gráficas de la ficha del cliente.
     * @param {number} clienteId @param {unknown} rangoPedido
     */
    async graficas(clienteId, rangoPedido) {
        if (this.enModoDemo()) throw new ErrorMedicionServicio('Las gráficas no están disponibles en la cuenta demo.', 403);
        const rango = rangoValido(rangoPedido);
        const { horas, segundosPorPunto } = RANGOS[rango];
        const hasta = this.ahora();
        const desde = new Date(hasta.getTime() - horas * 60 * 60 * 1000);
        const mes = inicioDelMes(hasta);
        const [puntos, dias, plan, estados, estadosMes] = await Promise.all([
            this.repo.serie(clienteId, desde, segundosPorPunto),
            this.repo.consumoPorDia(clienteId, desde),
            this.repo.planDeCliente(clienteId),
            this.repo.estadosOnu(clienteId, desde),
            this.repo.estadosOnu(clienteId, mes)
        ]);
        const serie = prepararSerie(puntos, { desde, hasta, segundosPorPunto });
        const consumo = prepararConsumo(dias);
        return {
            rango,
            segundosPorPunto,
            hayDatos: puntos.length > 0,
            serie,
            consumo,
            resumen: resumirGraficas(serie, consumo),
            disponibilidad: {
                rango: calcularDisponibilidad(estados),
                mes: { desde: mes.toISOString(), ...calcularDisponibilidad(estadosMes) }
            },
            plan: plan ? {
                bajadaMbps: Number(plan.velocidad_descarga) || null,
                subidaMbps: Number(plan.velocidad_subida) || null
            } : null
        };
    }
}

module.exports = { MedicionService, ErrorMedicionServicio, DIAS_GUARDADOS };
