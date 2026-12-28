// Acceso al MikroTik con los datos del .env (solo lectura por ahora)
const { ejecutarEnMikrotik, ErrorMikrotik } = require('./apiRouterOS');
const { comandoPing } = require('../../domain/mikrotik/ping');

function accesoMikrotik() {
    const puerto = Number(process.env.MIKROTIK_PORT || 8729);
    return {
        host: process.env.MIKROTIK_HOST,
        puerto,
        usuario: process.env.MIKROTIK_USER,
        clave: process.env.MIKROTIK_PASSWORD,
        // 8728 es la API sin cifrar; cualquier otro puerto se usa con TLS
        tls: puerto !== 8728,
        // Huella SHA-256 del certificado del router (opcional, recomendada)
        huella: process.env.MIKROTIK_FINGERPRINT || ''
    };
}

const configurado = () => Boolean(process.env.MIKROTIK_HOST && process.env.MIKROTIK_USER && process.env.MIKROTIK_PASSWORD);

const mikrotik = {
    configurado,
    async leerColas() {
        const [colas] = await ejecutarEnMikrotik(accesoMikrotik(), [
            ['/queue/simple/print', '=.proplist=.id,name,target,max-limit,disabled,comment']
        ]);
        return colas;
    },
    /** Bytes acumulados de cada cola desde que el router encendió */
    async leerTrafico() {
        const [colas] = await ejecutarEnMikrotik(accesoMikrotik(), [
            ['/queue/simple/print', '=.proplist=target,bytes,disabled']
        ]);
        return colas;
    },
    /** Ping desde el router (no cambia nada en la configuración) */
    async ping(ip) {
        const [respuestas] = await ejecutarEnMikrotik(accesoMikrotik(), [comandoPing(ip)]);
        return respuestas;
    },
    async leerLista(lista) {
        const [entradas] = await ejecutarEnMikrotik(accesoMikrotik(), [
            ['/ip/firewall/address-list/print', '=.proplist=.id,address,comment,disabled', `?list=${lista}`]
        ]);
        return entradas;
    },
    async identidad() {
        const [[identidad], [recursos]] = await ejecutarEnMikrotik(accesoMikrotik(), [
            ['/system/identity/print'],
            ['/system/resource/print', '=.proplist=version,uptime,board-name']
        ]);
        return { nombre: identidad?.name, version: recursos?.version, uptime: recursos?.uptime, modelo: recursos?.['board-name'] };
    }
};

module.exports = { mikrotik, ErrorMikrotik };
