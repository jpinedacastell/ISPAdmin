// @ts-check

// Decide qué clientes van a la lista de corte y cuáles ya se pueden reconectar.
// Un cliente pasa a "por cortar" cuando su factura más vieja sin pagar lleva
// más de `diasGracia` días vencida. Un cliente cortado pasa a "por reconectar"
// cuando ya no tiene facturas vencidas.

const DIA_MS = 24 * 60 * 60 * 1000;

/** Días entre dos fechas YYYY-MM-DD (b - a). */
function diasEntre(a, b) {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA_MS);
}

/**
 * @typedef {object} ClienteCorte
 * @property {number} id
 * @property {string} nombre
 * @property {string} apellido
 * @property {string | null} telefono
 * @property {'activo' | 'cortado'} servicio
 * @property {string | null} fecha_corte
 * @property {string | null} vencimiento_mas_antiguo YYYY-MM-DD de la factura vencida más vieja con saldo
 * @property {number | string} deuda_vencida
 * @property {number | string} facturas_vencidas
 */

/**
 * @param {{ clientes: ClienteCorte[], hoy: string, diasGracia: number }} datos
 */
function clasificarCortes({ clientes, hoy, diasGracia }) {
    const porCortar = [];
    const porReconectar = [];
    const cortados = [];

    for (const c of clientes) {
        const deuda = Number(c.deuda_vencida) || 0;
        const diasVencido = c.vencimiento_mas_antiguo ? diasEntre(c.vencimiento_mas_antiguo, hoy) : 0;
        const fila = {
            ...c,
            deuda_vencida: deuda,
            facturas_vencidas: Number(c.facturas_vencidas) || 0,
            dias_vencido: diasVencido
        };

        if (c.servicio === 'cortado') {
            if (deuda > 0) cortados.push(fila);
            else porReconectar.push(fila);
        } else if (deuda > 0 && diasVencido > diasGracia) {
            porCortar.push(fila);
        }
    }

    porCortar.sort((a, b) => b.dias_vencido - a.dias_vencido || b.deuda_vencida - a.deuda_vencida);
    cortados.sort((a, b) => b.deuda_vencida - a.deuda_vencida);

    return {
        porCortar,
        porReconectar,
        cortados,
        resumen: {
            porCortar: porCortar.length,
            porReconectar: porReconectar.length,
            cortados: cortados.length,
            deudaPorCortar: porCortar.reduce((s, c) => s + c.deuda_vencida, 0)
        }
    };
}

module.exports = { clasificarCortes, diasEntre };
