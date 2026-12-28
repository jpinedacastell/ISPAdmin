// @ts-check
// Ping desde el MikroTik hasta el equipo del cliente

const PAQUETES = 4;

/**
 * RouterOS da los tiempos como "1ms394us", "394us" o "1s2ms". Devuelve milisegundos.
 * @param {unknown} texto
 * @returns {number | null}
 */
function milisegundos(texto) {
    const partes = String(texto ?? '').match(/\d+(\.\d+)?(ms|us|s)/g);
    if (!partes) return null;
    let total = 0;
    for (const parte of partes) {
        const [, numero, unidad] = /** @type {RegExpMatchArray} */ (parte.match(/^(\d+(?:\.\d+)?)(ms|us|s)$/));
        const valor = Number(numero);
        total += unidad === 's' ? valor * 1000 : unidad === 'ms' ? valor : valor / 1000;
    }
    return Math.round(total * 100) / 100;
}

/**
 * Resume las respuestas de /ping: una por paquete, la última trae los totales.
 * @param {Record<string, string>[]} respuestas
 */
function resumenPing(respuestas) {
    const paquetes = respuestas
        .filter((r) => r.seq !== undefined)
        .map((r) => ({
            numero: Number(r.seq) + 1,
            ms: r.status ? null : milisegundos(r.time),
            ttl: r.ttl ? Number(r.ttl) : null,
            estado: r.status || 'ok'
        }));
    const ultima = respuestas[respuestas.length - 1] || {};
    const enviados = Number(ultima.sent ?? paquetes.length) || 0;
    const recibidos = Number(ultima.received ?? paquetes.filter((p) => p.ms !== null).length) || 0;
    const tiempos = paquetes.map((p) => p.ms).filter((ms) => ms !== null);
    const promedio = milisegundos(ultima['avg-rtt'])
        ?? (tiempos.length ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length * 100) / 100 : null);
    return {
        enviados,
        recibidos,
        perdida: enviados ? Math.round((enviados - recibidos) / enviados * 100) : 100,
        minimo: milisegundos(ultima['min-rtt']) ?? (tiempos.length ? Math.min(...tiempos) : null),
        promedio,
        maximo: milisegundos(ultima['max-rtt']) ?? (tiempos.length ? Math.max(...tiempos) : null),
        paquetes
    };
}

/** Comando de RouterOS para el ping. @param {string} ip */
function comandoPing(ip) {
    return ['/ping', `=address=${ip}`, `=count=${PAQUETES}`, '=interval=0.5'];
}

module.exports = { PAQUETES, milisegundos, resumenPing, comandoPing };
