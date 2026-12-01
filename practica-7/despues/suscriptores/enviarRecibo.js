// Envía el recibo al cliente. Si WhatsApp falla, el worker lo reintenta;
// el pago ya quedó guardado.
function enviarRecibo({ db, whatsapp, cacheConfig }) {
    return {
        nombre: 'enviar-recibo',
        async manejar({ datos }) {
            const cliente = db.tablas.clientes.find((c) => c.id === datos.clienteId);
            const config = await cacheConfig.obtener();
            await whatsapp.enviar(cliente.telefono, `${config.nombreSistema}: recibimos su pago de ${config.moneda} ${datos.monto}`);
        }
    };
}

module.exports = { enviarRecibo };
