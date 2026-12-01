// Guarda un valor en memoria durante `ttlMs`. Se puede invalidar a mano
// cuando el dato cambia, por ejemplo cuando llega un pago.

function crearCache({ ttlMs, cargar, reloj = Date.now }) {
    let valor;
    let venceEn = 0;

    return {
        async obtener() {
            if (reloj() < venceEn) return valor;
            valor = await cargar();
            venceEn = reloj() + ttlMs;
            return valor;
        },
        invalidar() {
            venceEn = 0;
        }
    };
}

module.exports = { crearCache };
