// Nuevo suscriptor que se agregó sin tocar registrarPago:
// recalcula el riesgo de morosidad del cliente con su historial.
// Es la misma regla que salió del análisis del proyecto de Ciencia de Datos:
// quien se atrasó en más de 2 de cada 3 facturas, casi siempre vuelve a atrasarse.

const nivelDeRiesgo = (tasa) => (tasa > 0.66 ? 'alto' : tasa > 0.33 ? 'medio' : 'bajo');

function recalcularRiesgo({ db }) {
    return {
        nombre: 'recalcular-riesgo',
        async manejar({ datos }) {
            const facturas = db.tablas.facturas.filter((f) => f.cliente_id === datos.clienteId && f.estado === 'pagada');
            const atrasadas = facturas.filter((f) => f.fecha_pago > f.fecha_vencimiento).length;
            const tasa = facturas.length ? atrasadas / facturas.length : 0;

            const fila = db.tablas.riesgo_clientes.find((r) => r.cliente_id === datos.clienteId);
            const nuevo = { cliente_id: datos.clienteId, tasa_atraso: +tasa.toFixed(2), riesgo: nivelDeRiesgo(tasa) };
            if (fila) Object.assign(fila, nuevo);
            else db.tablas.riesgo_clientes.push(nuevo);
        }
    };
}

module.exports = { recalcularRiesgo, nivelDeRiesgo };
