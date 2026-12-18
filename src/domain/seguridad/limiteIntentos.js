// Cuenta los intentos fallidos de login por usuario y bloquea un rato
// cuando hay demasiados seguidos. Se guarda en memoria: si la app se
// reinicia, los contadores vuelven a cero.

const MINUTO = 60 * 1000;

class LimiteIntentos {
    /**
     * @param {object} [opciones]
     * @param {number} [opciones.maxIntentos] fallos permitidos dentro de la ventana
     * @param {number} [opciones.ventanaMs] tiempo en que se cuentan los fallos
     * @param {number} [opciones.bloqueoMs] cuánto dura el bloqueo
     * @param {() => number} [opciones.ahora] reloj (se cambia en las pruebas)
     */
    constructor({ maxIntentos = 5, ventanaMs = 15 * MINUTO, bloqueoMs = 15 * MINUTO, ahora = Date.now } = {}) {
        this.maxIntentos = maxIntentos;
        this.ventanaMs = ventanaMs;
        this.bloqueoMs = bloqueoMs;
        this.ahora = ahora;
        /** @type {Map<string, { fallos: number, desde: number, bloqueadoHasta: number }>} */
        this.registros = new Map();
    }

    static clave(usuario) {
        return String(usuario || '').trim().toLowerCase();
    }

    /** @returns {{ bloqueado: boolean, segundosRestantes: number }} */
    estado(usuario) {
        const registro = this.registros.get(LimiteIntentos.clave(usuario));
        const ahora = this.ahora();
        if (!registro || registro.bloqueadoHasta <= ahora) {
            return { bloqueado: false, segundosRestantes: 0 };
        }
        return { bloqueado: true, segundosRestantes: Math.ceil((registro.bloqueadoHasta - ahora) / 1000) };
    }

    /** Suma un fallo y devuelve el estado después de sumarlo. */
    registrarFallo(usuario) {
        const clave = LimiteIntentos.clave(usuario);
        const ahora = this.ahora();
        this.limpiarViejos(ahora);

        let registro = this.registros.get(clave);
        if (!registro || ahora - registro.desde > this.ventanaMs || (registro.bloqueadoHasta && registro.bloqueadoHasta <= ahora)) {
            registro = { fallos: 0, desde: ahora, bloqueadoHasta: 0 };
        }
        registro.fallos += 1;
        if (registro.fallos >= this.maxIntentos) {
            registro.bloqueadoHasta = ahora + this.bloqueoMs;
        }
        this.registros.set(clave, registro);
        return this.estado(usuario);
    }

    /** Al entrar bien se olvidan los fallos anteriores. */
    limpiar(usuario) {
        this.registros.delete(LimiteIntentos.clave(usuario));
    }

    limpiarViejos(ahora) {
        if (this.registros.size < 500) return;
        for (const [clave, r] of this.registros) {
            if (r.bloqueadoHasta <= ahora && ahora - r.desde > this.ventanaMs) this.registros.delete(clave);
        }
    }
}

function mensajeBloqueo(segundos) {
    const minutos = Math.max(1, Math.ceil(segundos / 60));
    return `Demasiados intentos fallidos. Espera ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} e intenta de nuevo.`;
}

module.exports = { LimiteIntentos, mensajeBloqueo };
