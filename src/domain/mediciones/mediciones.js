// @ts-check
// Mediciones de cada cliente para las gráficas: señal de la ONU y tráfico de su cola.
const { ipDeTarget } = require('../mikrotik/colas');

// Rangos que se pueden ver en la ficha y de cuántos segundos es cada punto
const RANGOS = {
    '24h': { horas: 24, segundosPorPunto: 5 * 60 },
    '7d': { horas: 7 * 24, segundosPorPunto: 60 * 60 },
    '30d': { horas: 30 * 24, segundosPorPunto: 4 * 60 * 60 }
};

// 1 Mbps durante 24 horas: 86400 s × 1 000 000 bits / 8 = 10.8 GB
const GB_POR_DIA_POR_MBPS = 86400 / 8 / 1000;

// Si entre dos mediciones pasa más que esto, no se calcula la velocidad
const MAX_SEGUNDOS_ENTRE_MEDICIONES = 30 * 60;

/** @param {unknown} rango */
const rangoValido = (rango) => (typeof rango === 'string' && Object.hasOwn(RANGOS, rango) ? rango : '24h');

/**
 * Los bytes de una cola simple vienen como "subida/bajada".
 * @param {unknown} texto
 * @returns {{ subida: number, bajada: number } | null}
 */
function bytesDeCola(texto) {
    const partes = String(texto ?? '').split('/');
    if (partes.length !== 2) return null;
    const [subida, bajada] = partes.map(Number);
    if (!Number.isFinite(subida) || !Number.isFinite(bajada) || subida < 0 || bajada < 0) return null;
    return { subida, bajada };
}

/**
 * Bytes que pasaron entre dos lecturas del contador.
 * Si el contador bajó es porque el router se reinició y empezó de cero.
 * @param {number} actual
 * @param {number | null | undefined} anterior
 */
function diferenciaContador(actual, anterior) {
    if (anterior === null || anterior === undefined) return null;
    return actual >= anterior ? actual - anterior : actual;
}

/**
 * Arma una fila de medición por cliente con lo que se pudo leer.
 * @param {{
 *   clientes: { id: number, ip: string | null, pon: string | null, onu_id: number | null }[],
 *   snmp: Record<string, any> | null,
 *   colas: { target?: string, bytes?: string, disabled?: string }[] | null,
 *   anteriores: Map<number, { contador_subida: number, contador_bajada: number, medido_en: Date }>,
 *   ahora: Date
 * }} datos
 */
function armarMediciones({ clientes, snmp, colas, anteriores, ahora }) {
    /** @type {Map<string, { subida: number, bajada: number }>} */
    const contadores = new Map();
    for (const cola of colas || []) {
        const ip = ipDeTarget(cola.target);
        const bytes = bytesDeCola(cola.bytes);
        if (ip && bytes && !contadores.has(ip)) contadores.set(ip, bytes);
    }

    const filas = [];
    for (const cliente of clientes) {
        const fila = {
            clienteId: cliente.id, medidoEn: ahora,
            rx: null, temperatura: null, enLinea: null,
            contadorSubida: null, contadorBajada: null,
            bytesSubida: null, bytesBajada: null, bpsSubida: null, bpsBajada: null
        };

        const onu = snmp && cliente.pon && cliente.onu_id ? snmp[`${cliente.pon}:${cliente.onu_id}`] : null;
        if (onu) {
            // SNMP entrega los valores como texto
            const rx = parseFloat(onu.rx);
            const temperatura = parseFloat(onu.temperatura);
            fila.enLinea = Number(onu.estado) === 3;
            // Apagada, la OLT reporta 0.00 de señal: eso no es un valor real
            if (fila.enLinea && Number.isFinite(rx) && rx !== 0) fila.rx = rx;
            if (fila.enLinea && Number.isFinite(temperatura)) fila.temperatura = temperatura;
        }

        const contador = cliente.ip ? contadores.get(cliente.ip) : null;
        if (contador) {
            fila.contadorSubida = contador.subida;
            fila.contadorBajada = contador.bajada;
            const anterior = anteriores.get(cliente.id);
            if (anterior) {
                fila.bytesSubida = diferenciaContador(contador.subida, anterior.contador_subida);
                fila.bytesBajada = diferenciaContador(contador.bajada, anterior.contador_bajada);
                const segundos = (ahora.getTime() - new Date(anterior.medido_en).getTime()) / 1000;
                if (segundos > 0 && segundos <= MAX_SEGUNDOS_ENTRE_MEDICIONES) {
                    fila.bpsSubida = Math.round(/** @type {number} */ (fila.bytesSubida) * 8 / segundos);
                    fila.bpsBajada = Math.round(/** @type {number} */ (fila.bytesBajada) * 8 / segundos);
                }
            }
        }

        if (fila.enLinea !== null || fila.contadorBajada !== null) filas.push(fila);
    }
    return filas;
}

const redondear = (/** @type {number} */ valor, decimales = 2) => Math.round(valor * 10 ** decimales) / 10 ** decimales;
const aNumero = (/** @type {any} */ valor) => (valor === null || valor === undefined ? null : Number(valor));

/**
 * Convierte los puntos agrupados de la base de datos al formato de las gráficas.
 * Los intervalos sin medición quedan en null para que la línea se corte ahí.
 * @param {any[]} puntos
 * @param {{ desde: Date, hasta: Date, segundosPorPunto: number }} rango
 */
function prepararSerie(puntos, { desde, hasta, segundosPorPunto }) {
    const paso = segundosPorPunto * 1000;
    const porInicio = new Map(puntos.map((p) => [new Date(p.desde).getTime(), p]));
    const serie = [];
    for (let t = Math.floor(desde.getTime() / paso) * paso; t <= hasta.getTime(); t += paso) {
        const p = porInicio.get(t) || {};
        const rx = aNumero(p.rx);
        const bajada = aNumero(p.bps_bajada);
        const subida = aNumero(p.bps_subida);
        serie.push({
            fecha: new Date(t).toISOString(),
            rx: rx === null ? null : redondear(rx),
            bajadaMbps: bajada === null ? null : redondear(bajada / 1e6),
            subidaMbps: subida === null ? null : redondear(subida / 1e6)
        });
    }
    return serie;
}

/**
 * Consumo por día en GB y el total del rango.
 * @param {{ dia: string | Date, bytes_subida: any, bytes_bajada: any }[]} dias
 */
function prepararConsumo(dias) {
    const lista = dias.map((d) => ({
        dia: d.dia instanceof Date ? d.dia.toISOString().slice(0, 10) : String(d.dia).slice(0, 10),
        bajadaGb: redondear(Number(d.bytes_bajada || 0) / 1e9, 3),
        subidaGb: redondear(Number(d.bytes_subida || 0) / 1e9, 3)
    }));
    const total = lista.reduce((suma, d) => ({
        bajadaGb: suma.bajadaGb + d.bajadaGb, subidaGb: suma.subidaGb + d.subidaGb
    }), { bajadaGb: 0, subidaGb: 0 });
    return { dias: lista, total: { bajadaGb: redondear(total.bajadaGb, 3), subidaGb: redondear(total.subidaGb, 3) } };
}

/** Promedio, mínimo y máximo de los valores que no son null. @param {(number | null)[]} valores */
function estadisticas(valores, decimales = 2) {
    const datos = /** @type {number[]} */ (valores.filter((v) => v !== null && Number.isFinite(v)));
    if (!datos.length) return null;
    return {
        promedio: redondear(datos.reduce((a, b) => a + b, 0) / datos.length, decimales),
        minimo: redondear(Math.min(...datos), decimales),
        maximo: redondear(Math.max(...datos), decimales)
    };
}

/**
 * Resumen que va arriba de cada gráfica.
 * @param {ReturnType<typeof prepararSerie>} serie
 * @param {ReturnType<typeof prepararConsumo>} consumo
 */
function resumirGraficas(serie, consumo) {
    const bajada = estadisticas(serie.map((p) => p.bajadaMbps), 6);
    const subida = estadisticas(serie.map((p) => p.subidaMbps), 6);
    const enDosDecimales = (/** @type {any} */ e) => e && ({
        promedio: redondear(e.promedio), minimo: redondear(e.minimo), maximo: redondear(e.maximo)
    });
    return {
        senal: estadisticas(serie.map((p) => p.rx)),
        bajada: enDosDecimales(bajada),
        subida: enDosDecimales(subida),
        // Se calcula con la velocidad promedio del tiempo medido, así los días
        // a medias (hoy o el primer día) no bajan el promedio
        consumoDiario: bajada && consumo.dias.length ? {
            bajadaGb: redondear(bajada.promedio * GB_POR_DIA_POR_MBPS, 3),
            subidaGb: redondear((subida?.promedio || 0) * GB_POR_DIA_POR_MBPS, 3)
        } : null
    };
}

const HORAS_HONDURAS = 6;
const SEGUNDOS_POR_MEDICION = 5 * 60;

/** Primer momento del mes actual en hora de Honduras (UTC-6). @param {Date} ahora */
function inicioDelMes(ahora) {
    const local = new Date(ahora.getTime() - HORAS_HONDURAS * 3600 * 1000);
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, HORAS_HONDURAS));
}

/**
 * Porcentaje del tiempo medido que la ONU estuvo en línea y sus caídas.
 * Una caída son mediciones seguidas con la ONU apagada.
 * @param {{ medido_en: Date | string, en_linea: number | boolean }[]} muestras ordenadas por fecha
 */
function calcularDisponibilidad(muestras) {
    const enLinea = muestras.filter((m) => Number(m.en_linea) === 1).length;
    /** @type {{ desde: string, hasta: string | null, minutos: number }[]} */
    const caidas = [];
    /** @type {Date | null} */
    let inicio = null;
    /** @type {Date | null} */
    let ultimaApagada = null;
    for (const m of muestras) {
        const fecha = new Date(m.medido_en);
        if (Number(m.en_linea) === 1) {
            if (inicio) {
                caidas.push({ desde: inicio.toISOString(), hasta: fecha.toISOString(), minutos: Math.round((fecha.getTime() - inicio.getTime()) / 60000) });
                inicio = null;
            }
        } else {
            if (!inicio) inicio = fecha;
            ultimaApagada = fecha;
        }
    }
    // Sigue apagada: se cuenta hasta la última medición más su intervalo
    if (inicio && ultimaApagada) {
        const minutos = Math.round((ultimaApagada.getTime() - inicio.getTime()) / 60000) + SEGUNDOS_POR_MEDICION / 60;
        caidas.push({ desde: inicio.toISOString(), hasta: null, minutos });
    }
    return {
        porcentaje: muestras.length ? redondear(enLinea / muestras.length * 100, 1) : null,
        medidas: muestras.length,
        minutosApagada: (muestras.length - enLinea) * SEGUNDOS_POR_MEDICION / 60,
        caidas: caidas.reverse()
    };
}

/**
 * Tráfico total de la red (suma de todos los clientes) para la gráfica del dashboard.
 * @param {any[]} puntos agrupados por la base de datos
 * @param {{ desde: Date, hasta: Date, segundosPorPunto: number }} rango
 * @param {number | null} capacidadMbps
 */
function prepararRed(puntos, { desde, hasta, segundosPorPunto }, capacidadMbps) {
    const paso = segundosPorPunto * 1000;
    const porInicio = new Map(puntos.map((p) => [new Date(p.desde).getTime(), p]));
    const mbps = (/** @type {any} */ v) => (v === null || v === undefined ? null : redondear(Number(v) / 1e6));
    const serie = [];
    for (let t = Math.floor(desde.getTime() / paso) * paso; t <= hasta.getTime(); t += paso) {
        const p = porInicio.get(t) || {};
        serie.push({
            fecha: new Date(t).toISOString(),
            bajadaMbps: mbps(p.bps_bajada),
            subidaMbps: mbps(p.bps_subida),
            picoBajadaMbps: mbps(p.pico_bajada)
        });
    }
    const conDatos = serie.filter((p) => p.picoBajadaMbps !== null);
    const pico = conDatos.reduce((mayor, p) => (!mayor || /** @type {number} */ (p.picoBajadaMbps) > /** @type {number} */ (mayor.picoBajadaMbps) ? p : mayor), /** @type {any} */ (null));
    const bajada = estadisticas(serie.map((p) => p.bajadaMbps));
    const subida = estadisticas(serie.map((p) => p.subidaMbps));
    return {
        serie,
        resumen: pico ? {
            picoMbps: pico.picoBajadaMbps,
            picoFecha: pico.fecha,
            promedioBajadaMbps: bajada?.promedio ?? null,
            promedioSubidaMbps: subida?.promedio ?? null,
            usoPico: capacidadMbps ? Math.round(pico.picoBajadaMbps / capacidadMbps * 100) : null
        } : null
    };
}

module.exports = {
    RANGOS, MAX_SEGUNDOS_ENTRE_MEDICIONES, rangoValido, bytesDeCola, diferenciaContador,
    armarMediciones, prepararSerie, prepararConsumo, estadisticas, resumirGraficas,
    inicioDelMes, calcularDisponibilidad, prepararRed
};
