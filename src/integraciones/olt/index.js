// Acceso a la OLT con los datos del .env
const { ejecutarEnOlt, ErrorOlt } = require('./consolaOlt');
const { leerOnusPorSnmp } = require('./snmpOlt');

function accesoOlt() {
    const env = process.env;
    return {
        host: env.OLT_HOST,
        puerto: Number(env.OLT_SSH_PORT || 22),
        usuario: env.OLT_USER,
        clave: env.OLT_PASSWORD,
        puertoSnmp: Number(env.OLT_SNMP_PORT || 161),
        comunidad: env.OLT_SNMP_COMMUNITY
    };
}

const oltConfigurada = () => Boolean(process.env.OLT_HOST && process.env.OLT_USER && process.env.OLT_PASSWORD);

// Mientras no se pruebe con una ONU de prueba, la OLT queda en solo lectura
const escrituraHabilitada = () => process.env.OLT_ESCRITURA === 'si';

const olt = {
    configurada: oltConfigurada,
    escrituraHabilitada,
    leerSnmp: (claves) => leerOnusPorSnmp(accesoOlt(), claves),
    leerConsola: (comandos) => ejecutarEnOlt(accesoOlt(), comandos),
    escribirConsola: (comandos) => {
        if (!escrituraHabilitada()) return Promise.reject(new ErrorOlt('La escritura en la OLT está desactivada'));
        return ejecutarEnOlt(accesoOlt(), comandos, { escribir: true, espera: 30000 });
    }
};

module.exports = { olt, ErrorOlt };
