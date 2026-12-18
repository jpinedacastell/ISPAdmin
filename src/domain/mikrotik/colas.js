// @ts-check
// Colas simples del MikroTik comparadas con los clientes de ISPAdmin.
// La unión es la IP fija: la cola apunta a la misma IP que tiene el cliente.
const { sugerirCliente, ipDeClienteValida } = require('../olt/onus');

const LISTA_MOROSOS = 'morosos';

/** "172.100.1.5/32,172.100.1.6/32" -> "172.100.1.5" (la primera IP). */
function ipDeTarget(target) {
    const m = String(target ?? '').match(/(\d{1,3}(?:\.\d{1,3}){3})/);
    return m ? m[1] : null;
}

/** "5M" o "5000000" -> "5 Mbps", "512k" -> "512 kbps", "0" -> "sin límite" */
function velocidadLegible(valor) {
    const m = String(valor ?? '').trim().match(/^(\d+(?:\.\d+)?)([kKmMgG]?)$/);
    if (!m || Number(m[1]) === 0) return 'sin límite';
    const multiplo = { '': 1, k: 1e3, m: 1e6, g: 1e9 }[m[2].toLowerCase()];
    const bps = Number(m[1]) * multiplo;
    const redondear = (n) => String(Math.round(n * 100) / 100);
    if (bps >= 1e9) return `${redondear(bps / 1e9)} Gbps`;
    if (bps >= 1e6) return `${redondear(bps / 1e6)} Mbps`;
    if (bps >= 1e3) return `${redondear(bps / 1e3)} kbps`;
    return `${bps} bps`;
}

/** max-limit viene como "subida/bajada". */
function limitesDeCola(maxLimit) {
    const [subida, bajada] = String(maxLimit ?? '').split('/');
    return { subida: velocidadLegible(subida), bajada: velocidadLegible(bajada ?? subida) };
}

/**
 * Une cada cola con su cliente por IP. Si no hay cliente con esa IP,
 * sugiere uno por el nombre de la cola.
 * @param {{ colas: any[], clientes: { id: number, nombre: string, apellido: string, ip: string | null, estado?: string }[] }} datos
 */
function compararColas({ colas, clientes }) {
    const porIp = new Map(clientes.filter((c) => c.ip).map((c) => [c.ip, c]));
    const conteoIp = {};
    for (const cola of colas) {
        const ip = ipDeTarget(cola.target);
        if (ip) conteoIp[ip] = (conteoIp[ip] || 0) + 1;
    }
    const ipsEnColas = new Set(Object.keys(conteoIp));
    // Para sugerir, solo clientes que todavía no tienen IP o cuya IP no está en ninguna cola
    const libres = clientes.filter((c) => !c.ip || !ipsEnColas.has(c.ip));

    const lista = colas.map((cola) => {
        const ip = ipDeTarget(cola.target);
        const cliente = ip ? porIp.get(ip) || null : null;
        return {
            id: cola['.id'],
            nombre: cola.name || '',
            ip,
            ipValida: ipDeClienteValida(ip),
            ...limitesDeCola(cola['max-limit']),
            deshabilitada: cola.disabled === 'true',
            comentario: cola.comment || '',
            ipRepetida: Boolean(ip && conteoIp[ip] > 1),
            cliente: cliente ? { id: cliente.id, nombre: `${cliente.nombre} ${cliente.apellido}` } : null,
            sugerido: cliente ? null : sugerirCliente(cola.name || cola.comment || '', libres)
        };
    }).sort((a, b) => numeroIp(a.ip) - numeroIp(b.ip));

    const clientesSinCola = clientes
        .filter((c) => c.estado !== 'inactivo' && (!c.ip || !ipsEnColas.has(c.ip)))
        .map((c) => ({ id: c.id, nombre: `${c.nombre} ${c.apellido}`, ip: c.ip }));

    return {
        colas: lista,
        clientesSinCola,
        resumen: {
            colas: lista.length,
            conCliente: lista.filter((c) => c.cliente).length,
            sinCliente: lista.filter((c) => !c.cliente).length,
            clientesSinCola: clientesSinCola.length
        }
    };
}

/** Para ordenar por IP: 172.100.1.25 -> número. */
function numeroIp(ip) {
    if (!ip) return Number.MAX_SAFE_INTEGER;
    return ip.split('.').reduce((total, parte) => total * 256 + Number(parte), 0);
}

/**
 * Qué IPs hay que agregar o quitar de la lista de morosos del MikroTik
 * para que quede igual a los clientes cortados en ISPAdmin.
 * Solo toca entradas que puso ISPAdmin (comentario que empieza con "ISPAdmin").
 * @param {string[]} ipsCortadas
 * @param {{ '.id': string, address: string, comment?: string }[]} enLista
 */
function cambiosListaMorosos(ipsCortadas, enLista) {
    const deseadas = new Set(ipsCortadas.filter(Boolean));
    const presentes = new Set(enLista.map((e) => e.address));
    return {
        agregar: [...deseadas].filter((ip) => !presentes.has(ip)),
        quitar: enLista.filter((e) => !deseadas.has(e.address) && String(e.comment || '').startsWith('ISPAdmin'))
    };
}

module.exports = { LISTA_MOROSOS, ipDeTarget, velocidadLegible, limitesDeCola, compararColas, numeroIp, cambiosListaMorosos };
