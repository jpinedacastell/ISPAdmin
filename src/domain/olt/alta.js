// @ts-check
// Comandos para dar de alta una ONU en la OLT VSOL, igual que como lo hacía AdminOLT.
const { GATEWAY, MASCARA, DNS, VLAN, SN_VALIDO, ipDeClienteValida, normalizar } = require('./onus');

const METODOS = {
    iphost: 'La OLT le pone la IP (iphost)',
    router: 'La OLT configura la WAN en modo router',
    manual: 'La IP se pone a mano en la ONU'
};

const PERFILES_ONU = ['VSOL-Generic', 'HG8010H', 'V2804RGT', 'HG8346M', 'EG8141A5', 'HG8120C', 'EG8247W5'];
const VELOCIDADES = ['ADMINOLT-100-MEGAS-DOWN', 'ADMINOLT-25-MEGAS-DOWN'];
const TCONT = 'ADMINOLT_TCONT_1G_GPON';
const PON_VALIDO = /^0\/[1-8]$/;

/** Descripción que acepta la OLT: sin tildes ni espacios, máximo 32 letras. */
function descripcionOnu(nombre, apellido) {
    const texto = normalizar(`${nombre} ${apellido}`)
        .split(' ').filter(Boolean)
        .map((p) => p[0].toUpperCase() + p.slice(1))
        .join('_');
    return texto.slice(0, 32) || 'Cliente';
}

/**
 * Revisa los datos del formulario de alta. Devuelve { error } o los datos limpios.
 * @param {any} datos
 */
function validarAlta(datos) {
    const pon = String(datos?.pon ?? '').trim();
    const sn = String(datos?.sn ?? '').trim().toUpperCase();
    const metodo = String(datos?.metodo ?? '').trim();
    const perfil = String(datos?.perfil ?? '').trim();
    const velocidad = String(datos?.velocidad ?? VELOCIDADES[0]).trim();
    const ip = String(datos?.ip ?? '').trim();
    const clienteId = Number(datos?.clienteId);

    if (!PON_VALIDO.test(pon)) return { error: 'Elija un puerto PON válido' };
    if (!SN_VALIDO.test(sn)) return { error: 'El número de serie debe tener 4 letras y 8 números/letras (ej. HWTC1234ABCD)' };
    if (!Number.isInteger(clienteId) || clienteId <= 0) return { error: 'Elija el cliente' };
    if (!Object.hasOwn(METODOS, metodo)) return { error: 'Elija cómo se configura la IP' };
    if (!PERFILES_ONU.includes(perfil)) return { error: 'Perfil de ONU no válido' };
    if (!VELOCIDADES.includes(velocidad)) return { error: 'Velocidad no válida' };
    if (!ipDeClienteValida(ip)) return { error: 'La IP debe ser de la red 172.100.1.2 a 172.100.1.254' };
    return { pon, sn, metodo, perfil, velocidad, ip, clienteId };
}

/**
 * Lista de comandos para la OLT, en el orden en que se mandan.
 * @param {{ pon: string, onuId: number, sn: string, perfil: string, descripcion: string,
 *           portid: number, velocidad: string, metodo: string, ip: string }} alta
 */
function comandosDeAlta(alta) {
    const n = alta.onuId;
    const comandos = [
        `interface gpon ${alta.pon}`,
        `onu add ${n} profile ${alta.perfil} sn ${alta.sn}`,
        `onu ${n} desc ${alta.descripcion}`,
        `onu ${n} tcont 1 dba ${TCONT}`,
        `onu ${n} gemport 1 tcont 1 portid ${alta.portid}`,
        `onu ${n} gemport 1 traffic-limit downstream ${alta.velocidad}`,
        `onu ${n} service INTERNET gemport 1 vlan ${VLAN}${alta.metodo === 'iphost' ? ' iphost 1' : ''}`,
        `onu ${n} service-port 1 gemport 1 uservlan ${VLAN} vlan ${VLAN}`
    ];
    if (alta.metodo === 'iphost') {
        comandos.push(
            `onu ${n} iphost 1 static-ip ${alta.ip} ${MASCARA} ${GATEWAY}`,
            `onu ${n} iphost 1 primary-dns ${DNS[0]} second-dns ${DNS[1]}`,
            `onu ${n} iphost 1 id INTERNET`
        );
    } else if (alta.metodo === 'router') {
        comandos.push(
            `onu ${n} pri wan_adv add route`,
            `onu ${n} pri wan_adv index 1 route mode internet mtu 1500`,
            `onu ${n} pri wan_adv index 1 route ipv4 static ip ${alta.ip} mask ${MASCARA} gw ${GATEWAY} dns master ${DNS[0]} slave ${DNS[1]} nat enable`,
            `onu ${n} pri wan_adv index 1 vlan tag wan_vlan ${VLAN} 0`,
            `onu ${n} pri wan_adv index 1 bind lan1 lan2 lan3 lan4 ssid1 ssid2 ssid3 ssid4`
        );
    }
    comandos.push('exit');
    return comandos;
}

/** Datos que el técnico pone a mano en la ONU cuando no toma la IP de la OLT. */
function datosParaTecnico(ip) {
    return { ip, mascara: MASCARA, gateway: GATEWAY, vlan: VLAN, dns1: DNS[0], dns2: DNS[1] };
}

/**
 * Método que se usó la última vez con ese perfil de ONU, para proponerlo.
 * Devuelve { perfil: metodo } con el más reciente de cada perfil.
 * @param {{ perfil: string | null, metodo_ip: string }[]} historial ordenado del más nuevo al más viejo
 */
function metodosPorPerfil(historial) {
    /** @type {Record<string, string>} */
    const metodos = {};
    for (const h of historial) {
        if (h.perfil && !metodos[h.perfil] && Object.hasOwn(METODOS, h.metodo_ip)) metodos[h.perfil] = h.metodo_ip;
    }
    return metodos;
}

module.exports = { METODOS, PERFILES_ONU, VELOCIDADES, descripcionOnu, validarAlta, comandosDeAlta, datosParaTecnico, metodosPorPerfil };
