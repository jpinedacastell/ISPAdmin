// Contrato de los eventos. Quien publica y quien escucha solo comparten esto,
// no se llaman entre sí.

const EVENTOS = Object.freeze({
    PAGO_REGISTRADO: 'pago.registrado'
});

const VERSION = 1;

function crearEvento(tipo, datos) {
    return { tipo, version: VERSION, datos, creado: new Date().toISOString() };
}

module.exports = { EVENTOS, crearEvento };
