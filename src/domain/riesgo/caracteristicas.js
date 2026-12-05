// @ts-check

// Variables del modelo de riesgo de atraso. Las usa el script de entrenamiento
// (ciencia-datos/entrenar.js) y la app para calcular el riesgo en vivo, así que
// las dos partes ven exactamente lo mismo.
//
// Regla principal: solo se usa lo que ya se sabía en la fecha de referencia.
// Una factura anterior que todavía estaba pendiente y con menos de 30 días de
// vencida no cuenta como "grave" ni como "no grave": aún no se sabe.

const DIA_MS = 24 * 60 * 60 * 1000;
const DIAS_ATRASO_GRAVE = 30;

const NOMBRES_CARACTERISTICAS = Object.freeze([
    'facturas_previas',
    'sin_historial',
    'tasa_grave_previa',
    'prom_dias_atraso_previo',
    'pendientes_vencidas',
    'antiguedad_meses',
    'precio_plan',
    'tiene_descuento',
    'dia_vencimiento'
]);

/**
 * @typedef {object} FacturaHistorial
 * @property {string} mesFacturado     YYYY-MM-DD
 * @property {string} fechaVencimiento YYYY-MM-DD
 * @property {string | null} fechaPago YYYY-MM-DD o null si sigue pendiente
 */

/**
 * @typedef {object} FacturaActual
 * @property {string} mesFacturado
 * @property {number} diaVencimiento
 * @property {number} precioPlan
 * @property {number} descuento
 */

/** @param {string} a @param {string} b */
const diasEntre = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DIA_MS);

/**
 * Días de atraso de una factura tal como se veían en `fechaRef`.
 * null si a esa fecha todavía no había vencido.
 * @param {FacturaHistorial} factura
 * @param {string} fechaRef
 */
function atrasoALaFecha(factura, fechaRef) {
    const pagadaAntes = factura.fechaPago !== null && factura.fechaPago <= fechaRef;
    if (pagadaAntes) return diasEntre(/** @type {string} */ (factura.fechaPago), factura.fechaVencimiento);
    if (fechaRef <= factura.fechaVencimiento) return null;
    return diasEntre(fechaRef, factura.fechaVencimiento);
}

/**
 * 1 si ya se sabe que fue grave, 0 si ya se sabe que no, null si aún no se sabe.
 * @param {FacturaHistorial} factura
 * @param {string} fechaRef
 */
function gravedadConocida(factura, fechaRef) {
    const atraso = atrasoALaFecha(factura, fechaRef);
    if (atraso === null) return null;
    if (atraso > DIAS_ATRASO_GRAVE) return 1;
    const pagadaAntes = factura.fechaPago !== null && factura.fechaPago <= fechaRef;
    return pagadaAntes ? 0 : null;
}

/** @param {number[]} valores */
const promedio = (valores) => (valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : 0);

/**
 * @param {FacturaHistorial[]} previas facturas anteriores del cliente, en cualquier orden
 * @param {FacturaActual} actual factura para la que se quiere estimar el riesgo
 * @param {string} [fechaRef] fecha en que se calcula; por defecto, el mes facturado
 * @returns {Record<string, number>}
 */
function construirCaracteristicas(previas, actual, fechaRef = actual.mesFacturado) {
    const anteriores = previas.filter((f) => f.mesFacturado < actual.mesFacturado);
    const gravedades = anteriores.map((f) => gravedadConocida(f, fechaRef)).filter((g) => g !== null);
    const atrasos = anteriores.map((f) => atrasoALaFecha(f, fechaRef)).filter((a) => a !== null);
    const primera = anteriores.reduce((min, f) => (f.mesFacturado < min ? f.mesFacturado : min), actual.mesFacturado);

    return {
        facturas_previas: anteriores.length,
        sin_historial: anteriores.length === 0 ? 1 : 0,
        tasa_grave_previa: promedio(/** @type {number[]} */ (gravedades)),
        prom_dias_atraso_previo: promedio(/** @type {number[]} */ (atrasos).map((a) => Math.max(a, 0))),
        pendientes_vencidas: anteriores.filter((f) => {
            const pendiente = f.fechaPago === null || f.fechaPago > fechaRef;
            return pendiente && fechaRef > f.fechaVencimiento;
        }).length,
        antiguedad_meses: Math.round(diasEntre(actual.mesFacturado, primera) / 30),
        precio_plan: actual.precioPlan,
        tiene_descuento: actual.descuento > 0 ? 1 : 0,
        dia_vencimiento: actual.diaVencimiento
    };
}

/**
 * Etiqueta de entrenamiento: 1 si la factura pasó de 30 días de atraso.
 * null si a la fecha de corte todavía no se puede saber.
 * @param {FacturaHistorial} factura
 * @param {string} fechaCorte
 */
const etiquetaAtrasoGrave = (factura, fechaCorte) => gravedadConocida(factura, fechaCorte);

/** @param {Record<string, number>} caracteristicas */
const aVector = (caracteristicas) => NOMBRES_CARACTERISTICAS.map((n) => caracteristicas[n]);

module.exports = {
    DIAS_ATRASO_GRAVE,
    NOMBRES_CARACTERISTICAS,
    atrasoALaFecha,
    construirCaracteristicas,
    etiquetaAtrasoGrave,
    aVector
};
