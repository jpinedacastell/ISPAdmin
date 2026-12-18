// Lectura por SNMP (solo lectura) del estado y la señal de las ONUs de la OLT VSOL.
const snmp = require('net-snmp');

const BASE = '1.3.6.1.4.1.37950.1.1.6.1.1.';
// columna de la tabla -> nombre del dato. El índice de cada fila es "puerto.onu".
const COLUMNAS = {
    '1.1.5': 'estado',
    '2.1.5': 'sn',
    '2.1.6': 'modelo',
    '3.1.3': 'temperatura',
    '3.1.7': 'rx',
    '4.1.20': 'encendida'
};
// La OLT responde lento y se traba si se le piden muchas cosas a la vez,
// por eso se pregunta en grupos pequeños y uno detrás de otro.
const POR_PEDIDO = 24;

function valorLegible(valor) {
    if (Buffer.isBuffer(valor)) return valor.toString('utf8').replace(/[^\x20-\x7e]/g, '').trim();
    return valor;
}

function pedir(sesion, oids) {
    return new Promise((resolve) => {
        try {
            sesion.get(oids, (error, varbinds) => resolve(error ? [] : varbinds));
        } catch {
            resolve([]);
        }
    });
}

/** "0/1:3" -> "1.3" */
const indiceSnmp = (clave) => {
    const m = String(clave).match(/^0\/(\d+):(\d+)$/);
    return m ? `${m[1]}.${m[2]}` : null;
};

/**
 * Lee los datos de las ONUs indicadas.
 * Devuelve { '0/1:3': { estado, sn, modelo, temperatura, rx, encendida }, ... }
 * @param {{ host: string, puertoSnmp: number, comunidad: string }} acceso
 * @param {string[]} claves ONUs como "0/1:3"
 */
async function leerOnusPorSnmp(acceso, claves) {
    const pedidos = [];
    for (const clave of claves) {
        const indice = indiceSnmp(clave);
        if (!indice) continue;
        for (const [columna, nombre] of Object.entries(COLUMNAS)) pedidos.push({ oid: `${BASE}${columna}.${indice}`, clave, nombre });
    }
    if (!pedidos.length) return {};

    const sesion = snmp.createSession(acceso.host, acceso.comunidad, {
        port: acceso.puertoSnmp, version: snmp.Version2c, timeout: 4000, retries: 1
    });
    sesion.on('error', () => {});
    const datos = {};
    let respuestas = 0;
    try {
        for (let i = 0; i < pedidos.length; i += POR_PEDIDO) {
            const grupo = pedidos.slice(i, i + POR_PEDIDO);
            const varbinds = await pedir(sesion, grupo.map((p) => p.oid));
            varbinds.forEach((vb, j) => {
                if (snmp.isVarbindError(vb) || !grupo[j]) return;
                respuestas++;
                (datos[grupo[j].clave] ||= {})[grupo[j].nombre] = valorLegible(vb.value);
            });
            // Si el primer grupo no contesta, la OLT no está respondiendo por SNMP
            if (i === 0 && respuestas === 0) throw new Error('La OLT no respondió por SNMP');
        }
        return datos;
    } finally {
        try { sesion.close(); } catch { /* ya estaba cerrada */ }
    }
}

module.exports = { leerOnusPorSnmp, indiceSnmp };
