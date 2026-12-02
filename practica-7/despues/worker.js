// Worker: revisa la cola cada cierto tiempo y entrega los eventos a sus suscriptores.
// En producción corre como un proceso aparte de la app web (ver ecosystem.config.js).

const { procesarPendientes } = require('./colaEventos');
const { EVENTOS } = require('./eventos');
const { enviarRecibo } = require('./suscriptores/enviarRecibo');
const { actualizarResumen } = require('./suscriptores/actualizarResumen');
const { recalcularRiesgo } = require('./suscriptores/recalcularRiesgo');

// Para agregar una tarea nueva después de un pago, se agrega aquí y no en registrarPago
function crearSuscriptores({ db, whatsapp, cacheConfig, cacheResumen }) {
    return {
        [EVENTOS.PAGO_REGISTRADO]: [
            enviarRecibo({ db, whatsapp, cacheConfig }),
            actualizarResumen({ cacheResumen }),
            recalcularRiesgo({ db })
        ]
    };
}

function iniciarWorker({ db, suscriptores, cadaMs = 1000 }) {
    let ocupado = false;
    const intervalo = setInterval(async () => {
        if (ocupado) return; // no empezar otra vuelta si la anterior sigue
        ocupado = true;
        try {
            await procesarPendientes(db, suscriptores);
        } finally {
            ocupado = false;
        }
    }, cadaMs);
    return () => clearInterval(intervalo);
}

module.exports = { crearSuscriptores, iniciarWorker };
