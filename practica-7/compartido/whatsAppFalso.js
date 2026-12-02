// Simula el envío del recibo por WhatsApp: tarda y a veces no está disponible
const { esperar } = require('./baseDatosEnMemoria');

class WhatsAppFalso {
    constructor({ latencia = 300, disponible = true } = {}) {
        this.latencia = latencia;
        this.disponible = disponible;
        this.enviados = [];
    }

    async enviar(telefono, mensaje) {
        await esperar(this.latencia);
        if (!this.disponible) throw new Error('WhatsApp no responde');
        this.enviados.push({ telefono, mensaje });
    }
}

module.exports = { WhatsAppFalso };
