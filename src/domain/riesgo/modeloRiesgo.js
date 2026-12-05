// @ts-check

const { NOMBRES_CARACTERISTICAS } = require('./caracteristicas');

/**
 * @typedef {object} ModeloLogistico
 * @property {string[]} caracteristicas orden de las variables
 * @property {number[]} medias          para estandarizar
 * @property {number[]} desviaciones
 * @property {number[]} coeficientes
 * @property {number} intercepto
 * @property {{ medio: number, alto: number }} umbrales
 */

// Aportes menores a este valor no se muestran como motivo
const APORTE_MINIMO = 0.1;

const NIVEL = Object.freeze({ BAJO: 'bajo', MEDIO: 'medio', ALTO: 'alto' });

// Texto que ve el administrador para cada variable
const DESCRIPCION = Object.freeze({
    facturas_previas: 'cantidad de facturas anteriores',
    sin_historial: 'cliente nuevo, sin historial',
    tasa_grave_previa: 'facturas anteriores con más de 30 días de atraso',
    prom_dias_atraso_previo: 'promedio de días de atraso',
    pendientes_vencidas: 'facturas vencidas sin pagar',
    antiguedad_meses: 'meses como cliente',
    precio_plan: 'precio del plan',
    tiene_descuento: 'tiene descuento',
    dia_vencimiento: 'día de vencimiento'
});

const sigmoide = (z) => 1 / (1 + Math.exp(-z));

/** @param {ModeloLogistico} modelo @param {number[]} vector */
function estandarizar(modelo, vector) {
    return vector.map((v, i) => (modelo.desviaciones[i] === 0 ? 0 : (v - modelo.medias[i]) / modelo.desviaciones[i]));
}

/** @param {ModeloLogistico} modelo @param {number[]} vector */
function probabilidad(modelo, vector) {
    const z = estandarizar(modelo, vector).reduce((s, x, i) => s + x * modelo.coeficientes[i], modelo.intercepto);
    return sigmoide(z);
}

/** @param {number} p @param {ModeloLogistico['umbrales']} umbrales */
function nivelDeRiesgo(p, umbrales) {
    if (p >= umbrales.alto) return NIVEL.ALTO;
    if (p >= umbrales.medio) return NIVEL.MEDIO;
    return NIVEL.BAJO;
}

/**
 * @param {Record<string, number>} caracteristicas
 * @param {ModeloLogistico} modelo
 * @param {number} [cantidadFactores]
 */
function predecirRiesgo(caracteristicas, modelo, cantidadFactores = 2) {
    if (modelo.caracteristicas.join() !== NOMBRES_CARACTERISTICAS.join()) {
        throw new Error('El modelo fue entrenado con otras variables; vuelva a entrenarlo');
    }
    const vector = modelo.caracteristicas.map((n) => caracteristicas[n]);
    const p = probabilidad(modelo, vector);

    // Motivos que se le muestran al administrador: variables que suben el riesgo
    // porque este cliente está por encima de lo normal en ellas
    const aportes = estandarizar(modelo, vector).map((x, i) => ({
        variable: modelo.caracteristicas[i],
        descripcion: DESCRIPCION[modelo.caracteristicas[i]] ?? modelo.caracteristicas[i],
        valor: vector[i],
        sobrePromedio: x > 0 && modelo.coeficientes[i] > 0,
        aporte: x * modelo.coeficientes[i]
    }));
    const factores = aportes
        .filter((a) => a.sobrePromedio && a.aporte >= APORTE_MINIMO)
        .sort((a, b) => b.aporte - a.aporte)
        .slice(0, cantidadFactores)
        .map(({ sobrePromedio, ...factor }) => factor);

    return { probabilidad: p, nivel: nivelDeRiesgo(p, modelo.umbrales), factores };
}

module.exports = { NIVEL, probabilidad, nivelDeRiesgo, predecirRiesgo };
