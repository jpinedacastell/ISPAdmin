// @ts-check
// Lectura de los datos de la OLT VSOL: configuración, señal e IPs.
// Todo aquí es puro (sin red ni base de datos) para poder probarlo.

const RED_CLIENTES = '172.100.1.';
const GATEWAY = '172.100.1.1';
const MASCARA = '255.255.255.0';
const DNS = ['8.8.8.8', '8.8.4.4'];
const VLAN = 100;
const MAX_ONUS_POR_PON = 128;
const PRIMER_PORTID = 145;
const SN_VALIDO = /^[A-Za-z0-9]{4}[0-9A-Fa-f]{8}$/;

/** Código de estado SNMP de la OLT a texto. */
function estadoOnu(codigo) {
    const n = Number(codigo);
    if (n === 3) return 'en_linea';
    if (n === 6) return 'apagada';
    if (Number.isFinite(n) && n > 0) return 'otro';
    return 'desconocido';
}

/**
 * Calidad de la señal que recibe la ONU (Rx en dBm).
 * Con la ONU apagada la OLT manda 0.00, eso no es señal.
 */
function calidadSenal(rx) {
    const n = Number(rx);
    if (!Number.isFinite(n) || n === 0) return null;
    if (n < -27) return 'mala';
    if (n < -25) return 'regular';
    return 'buena';
}

/** "15880 s" -> 15880; "N/A" -> null */
function segundosEncendida(texto) {
    const m = String(texto ?? '').match(/^(\d+)/);
    return m ? Number(m[1]) : null;
}

/** Texto corto de tiempo encendida: "3 d 4 h", "5 h 10 min", "12 min". */
function tiempoLegible(segundos) {
    if (segundos === null || segundos === undefined) return '';
    const d = Math.floor(segundos / 86400);
    const h = Math.floor((segundos % 86400) / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    if (d > 0) return `${d} d ${h} h`;
    if (h > 0) return `${h} h ${m} min`;
    return `${m} min`;
}

/**
 * Saca de `show running-config` los datos de cada ONU.
 * Busca los bloques "interface gpon 0/N" y dentro las líneas "onu ...".
 * @param {string} texto
 */
function parsearConfiguracion(texto) {
    /** @type {Map<string, any>} */
    const onus = new Map();
    let pon = null;
    const obtener = (id) => {
        const clave = `${pon}:${id}`;
        if (!onus.has(clave)) {
            onus.set(clave, { pon, onuId: id, sn: null, perfil: null, descripcion: '', modo: 'manual', ip: null, portid: null, velocidad: null });
        }
        return onus.get(clave);
    };
    for (const cruda of String(texto).replace(/\r/g, '').split('\n')) {
        const linea = cruda.trim();
        const inicio = linea.match(/^interface gpon (\d+\/\d+)$/);
        if (inicio) { pon = inicio[1]; continue; }
        if (linea === 'exit') { pon = null; continue; }
        if (!pon) continue;

        let m;
        if ((m = linea.match(/^onu add (\d+) profile (\S+) sn (\S+)/))) {
            const onu = obtener(Number(m[1]));
            onu.perfil = m[2];
            onu.sn = m[3].toUpperCase();
        } else if ((m = linea.match(/^onu (\d+) desc (.+)$/))) {
            obtener(Number(m[1])).descripcion = m[2].trim();
        } else if ((m = linea.match(/^onu (\d+) gemport \d+ tcont \d+ portid (\d+)/))) {
            obtener(Number(m[1])).portid = Number(m[2]);
        } else if ((m = linea.match(/^onu (\d+) gemport \d+ traffic-limit downstream (\S+)/))) {
            obtener(Number(m[1])).velocidad = m[2];
        } else if ((m = linea.match(/^onu (\d+) iphost \d+ static-ip (\d+\.\d+\.\d+\.\d+)/))) {
            const onu = obtener(Number(m[1]));
            onu.modo = 'iphost';
            onu.ip = m[2];
        } else if ((m = linea.match(/^onu (\d+) pri wan_adv index \d+ route ipv4 static ip (\d+\.\d+\.\d+\.\d+)/))) {
            const onu = obtener(Number(m[1]));
            onu.modo = 'router';
            onu.ip = m[2];
        } else if ((m = linea.match(/^onu (\d+) portvlan eth \d+ mode tag/))) {
            const onu = obtener(Number(m[1]));
            if (onu.modo === 'manual') onu.modo = 'puente';
        }
    }
    return [...onus.values()].filter((onu) => onu.sn);
}

/**
 * Busca números de serie en la salida de `show onu auto-find`.
 * El formato cambia entre versiones, así que solo se fija en los SN.
 */
function parsearAutoFind(texto) {
    const vistos = new Set();
    for (const m of String(texto).matchAll(/\b([A-Za-z0-9]{4}[0-9A-Fa-f]{8})\b/g)) {
        if (/^[0-9]+$/.test(m[1])) continue;
        vistos.add(m[1].toUpperCase());
    }
    return [...vistos];
}

/** IPs que aparecen en más de una ONU. Devuelve { ip: ['0/1:5', '0/1:7'] }. */
function ipsDuplicadas(onus) {
    /** @type {Record<string, string[]>} */
    const porIp = {};
    for (const onu of onus) {
        if (!onu.ip) continue;
        (porIp[onu.ip] ||= []).push(`${onu.pon}:${onu.onuId}`);
    }
    return Object.fromEntries(Object.entries(porIp).filter(([, lista]) => lista.length > 1));
}

/** Número de ONU más bajo que está libre en ese puerto (1 a 128). */
function siguienteOnuId(onus, pon) {
    const usados = new Set(onus.filter((o) => o.pon === pon).map((o) => o.onuId));
    for (let id = 1; id <= MAX_ONUS_POR_PON; id++) if (!usados.has(id)) return id;
    return null;
}

/** portid para el gemport: el más alto del puerto + 1 (empieza en 145). */
function siguientePortId(onus, pon) {
    const usados = onus.filter((o) => o.pon === pon && o.portid).map((o) => o.portid);
    return usados.length ? Math.max(...usados) + 1 : PRIMER_PORTID;
}

/**
 * Primera IP libre de la red de clientes, revisando las ONUs de todos los
 * puertos y las IPs guardadas en los clientes. El .1 es el gateway.
 * @param {string[]} ipsOcupadas
 */
function siguienteIpLibre(ipsOcupadas) {
    const ocupadas = new Set(ipsOcupadas.filter(Boolean));
    for (let n = 2; n <= 254; n++) {
        const ip = RED_CLIENTES + n;
        if (!ocupadas.has(ip)) return ip;
    }
    return null;
}

/** IP válida dentro de la red de clientes (sin el gateway ni el broadcast). */
function ipDeClienteValida(ip) {
    const m = String(ip ?? '').trim().match(/^172\.100\.1\.(\d{1,3})$/);
    if (!m) return false;
    const n = Number(m[1]);
    return n >= 2 && n <= 254 && String(n) === m[1];
}

/** Quita tildes, deja letras y números en minúscula. */
function normalizar(texto) {
    return String(texto ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Sugiere el cliente que más se parece a la descripción de la ONU.
 * Cuenta cuántas palabras del nombre y apellido salen en la descripción.
 * @param {string} descripcion
 * @param {{ id: number, nombre: string, apellido: string }[]} clientes
 */
function sugerirCliente(descripcion, clientes) {
    const palabras = new Set(normalizar(descripcion).split(' ').filter((p) => p.length > 2));
    if (palabras.size === 0) return null;
    let mejor = null;
    let mejorPuntos = 0;
    for (const cliente of clientes) {
        const delCliente = normalizar(`${cliente.nombre} ${cliente.apellido}`).split(' ').filter((p) => p.length > 2);
        const puntos = delCliente.filter((p) => palabras.has(p)).length;
        if (puntos > mejorPuntos) { mejor = cliente; mejorPuntos = puntos; }
    }
    return mejorPuntos >= 2 || (mejorPuntos === 1 && palabras.size === 1) ? mejor : null;
}

/**
 * Junta lo que dice la configuración, lo que dice SNMP y los clientes
 * vinculados en una sola lista para la pantalla.
 * @param {{ configuracion: any[], snmp: Record<string, any>, vinculos: any[], clientes: any[] }} datos
 */
function armarListaOnus({ configuracion, snmp, vinculos, clientes }) {
    const porSn = new Map(vinculos.map((v) => [String(v.sn).toUpperCase(), v]));
    const duplicadas = ipsDuplicadas(configuracion);
    const vinculados = new Set(vinculos.map((v) => v.cliente_id));
    const libres = clientes.filter((c) => !vinculados.has(c.id));

    const onus = configuracion.map((onu) => {
        const extra = snmp[`${onu.pon}:${onu.onuId}`] || {};
        const vinculo = porSn.get(onu.sn) || null;
        const rx = Number(extra.rx);
        return {
            ...onu,
            estado: estadoOnu(extra.estado),
            modelo: extra.modelo && extra.modelo !== 'unknown' ? extra.modelo : null,
            rx: Number.isFinite(rx) && rx !== 0 ? rx : null,
            senal: calidadSenal(extra.rx),
            temperatura: Number(extra.temperatura) || null,
            encendida: tiempoLegible(segundosEncendida(extra.encendida)),
            ipRepetida: Boolean(onu.ip && duplicadas[onu.ip]),
            cliente: vinculo ? { id: vinculo.cliente_id, nombre: `${vinculo.nombre} ${vinculo.apellido}` } : null,
            sugerido: vinculo ? null : sugerirCliente(onu.descripcion, libres)
        };
    }).sort((a, b) => a.pon.localeCompare(b.pon) || a.onuId - b.onuId);

    const resumen = {
        total: onus.length,
        enLinea: onus.filter((o) => o.estado === 'en_linea').length,
        apagadas: onus.filter((o) => o.estado === 'apagada').length,
        senalMala: onus.filter((o) => o.senal === 'mala').length,
        sinCliente: onus.filter((o) => !o.cliente).length
    };
    return { onus, resumen, duplicadas };
}

module.exports = {
    RED_CLIENTES, GATEWAY, MASCARA, DNS, VLAN, SN_VALIDO, PRIMER_PORTID,
    estadoOnu, calidadSenal, segundosEncendida, tiempoLegible,
    parsearConfiguracion, parsearAutoFind, ipsDuplicadas,
    siguienteOnuId, siguientePortId, siguienteIpLibre, ipDeClienteValida,
    normalizar, sugerirCliente, armarListaOnus
};
