// Cola de eventos con el patrón outbox: el evento se guarda en una tabla
// dentro de la misma transacción que el pago, y un worker lo procesa después.
// En MariaDB la tabla está en sql/001_eventos.sql.

const MAX_INTENTOS = 5;
const ESTADO = Object.freeze({ PENDIENTE: 'pendiente', PROCESADO: 'procesado', FALLIDO: 'fallido' });

// Se llama con la transacción del pago: si el pago se deshace, el evento también
function publicar(tx, evento) {
    return tx.insertar('eventos', { ...evento, estado: ESTADO.PENDIENTE, intentos: 0, ultimo_error: null });
}

// suscriptores: { [tipoEvento]: [{ nombre, manejar(evento) }] }
async function procesarPendientes(db, suscriptores) {
    const pendientes = db.tablas.eventos.filter((e) => e.estado === ESTADO.PENDIENTE);
    for (const evento of pendientes) {
        const errores = [];
        for (const suscriptor of suscriptores[evento.tipo] ?? []) {
            if (yaProcesado(db, evento.id, suscriptor.nombre)) continue; // no repetir en un reintento
            try {
                await suscriptor.manejar(evento);
                db.tablas.eventos_procesados.push({ evento_id: evento.id, suscriptor: suscriptor.nombre });
            } catch (error) {
                errores.push(`${suscriptor.nombre}: ${error.message}`);
            }
        }
        marcarResultado(evento, errores);
    }
    return pendientes.length;
}

function yaProcesado(db, eventoId, suscriptor) {
    return db.tablas.eventos_procesados.some((p) => p.evento_id === eventoId && p.suscriptor === suscriptor);
}

function marcarResultado(evento, errores) {
    if (errores.length === 0) {
        evento.estado = ESTADO.PROCESADO;
        return;
    }
    evento.intentos++;
    evento.ultimo_error = errores.join('; ');
    if (evento.intentos >= MAX_INTENTOS) evento.estado = ESTADO.FALLIDO;
}

module.exports = { publicar, procesarPendientes, ESTADO, MAX_INTENTOS };
