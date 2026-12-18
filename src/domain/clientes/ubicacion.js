// @ts-check
// Validación de coordenadas y color de cada cliente en el mapa.

// Si no hay clientes ubicados, el mapa abre en Cofradía, Cortés
const CENTRO_POR_DEFECTO = Object.freeze({ latitud: 15.4153, longitud: -88.1525 });

const ESTADOS_MAPA = Object.freeze({
    al_dia: { texto: 'Al día', color: '#198754' },
    pendiente: { texto: 'Factura pendiente', color: '#f0ad00' },
    vencida: { texto: 'Facturas vencidas', color: '#dc3545' },
    inactivo: { texto: 'Sin servicio', color: '#6c757d' }
});

/**
 * Convierte lo que llega del formulario. Las dos vacías borran la ubicación.
 * @param {unknown} latitud
 * @param {unknown} longitud
 * @returns {{ error: string } | { latitud: number | null, longitud: number | null }}
 */
function leerUbicacion(latitud, longitud) {
    const vacio = (v) => v === null || v === undefined || String(v).trim() === '';
    if (vacio(latitud) && vacio(longitud)) return { latitud: null, longitud: null };
    if (vacio(latitud) || vacio(longitud)) return { error: 'Faltan la latitud o la longitud' };

    const lat = Number(latitud);
    const lng = Number(longitud);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: 'La latitud debe estar entre -90 y 90' };
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { error: 'La longitud debe estar entre -180 y 180' };

    const redondear = (n) => Math.round(n * 1e6) / 1e6;
    return { latitud: redondear(lat), longitud: redondear(lng) };
}

/**
 * @param {{ plan_activo: number | null, facturas_vencidas: number | string, facturas_pendientes: number | string }} fila
 * @returns {keyof typeof ESTADOS_MAPA}
 */
function estadoEnMapa(fila) {
    if (!Number(fila.plan_activo)) return 'inactivo';
    if (Number(fila.facturas_vencidas) > 0) return 'vencida';
    if (Number(fila.facturas_pendientes) > 0) return 'pendiente';
    return 'al_dia';
}

/**
 * Separa a los clientes con coordenadas de los que todavía no tienen.
 * @param {any[]} filas
 */
function armarMapa(filas) {
    const ubicados = [];
    const sinUbicacion = [];
    const conteo = { al_dia: 0, pendiente: 0, vencida: 0, inactivo: 0 };

    for (const f of filas) {
        const estado = estadoEnMapa(f);
        const cliente = {
            id: f.id,
            nombre: `${f.nombre} ${f.apellido}`.trim(),
            telefono: f.telefono || '',
            direccion: f.direccion || '',
            plan: f.plan_nombre || 'Sin plan',
            saldo: Number(f.saldo_pendiente) || 0,
            estado
        };
        if (f.latitud === null || f.latitud === undefined || f.longitud === null || f.longitud === undefined) {
            sinUbicacion.push(cliente);
        } else {
            ubicados.push({ ...cliente, latitud: Number(f.latitud), longitud: Number(f.longitud) });
            conteo[estado] += 1;
        }
    }
    return { ubicados, sinUbicacion, conteo };
}

module.exports = { CENTRO_POR_DEFECTO, ESTADOS_MAPA, leerUbicacion, estadoEnMapa, armarMapa };
