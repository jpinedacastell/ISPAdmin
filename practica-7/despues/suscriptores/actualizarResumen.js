// El dashboard lee el resumen de la caché. Cuando entra un pago, la caché
// se invalida y la siguiente visita al dashboard lo recalcula una sola vez.
function actualizarResumen({ cacheResumen }) {
    return {
        nombre: 'actualizar-resumen',
        async manejar() {
            cacheResumen.invalidar();
        }
    };
}

module.exports = { actualizarResumen };
