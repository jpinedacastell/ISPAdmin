// @ts-check
const { compararColas, ipDeTarget, LISTA_MOROSOS } = require('../../domain/mikrotik/colas');
const { ipDeClienteValida } = require('../../domain/olt/onus');
const { resumenPing } = require('../../domain/mikrotik/ping');

class ErrorMikrotikServicio extends Error {
    /** @param {string} mensaje @param {number} estado */
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

const VIGENCIA_MS = 60 * 1000;

class MikrotikService {
    /**
     * @param {{ mikrotikRepository: import('../../repositories/MikrotikRepository').MikrotikRepository,
     *           mikrotik: any, enModoDemo: () => boolean, ahora?: () => number }} deps
     */
    constructor({ mikrotikRepository, mikrotik, enModoDemo, ahora = Date.now }) {
        this.repo = mikrotikRepository;
        this.mikrotik = mikrotik;
        this.enModoDemo = enModoDemo;
        this.ahora = ahora;
        /** @type {{ colas: any[], leidoEn: number } | null} */
        this.cache = null;
        /** Clientes con un ping en curso, para no mandar varios a la vez */
        this.pingsEnCurso = new Set();
    }

    /** La cuenta demo nunca habla con el MikroTik real. */
    revisarAcceso() {
        if (this.enModoDemo()) throw new ErrorMikrotikServicio('El MikroTik no está disponible en la cuenta demo.', 403);
        if (!this.mikrotik.configurado()) throw new ErrorMikrotikServicio('Falta configurar el MikroTik en el servidor.', 503);
    }

    /** Colas simples del router. Guarda la lectura un minuto. */
    async leerColas({ fresco = false } = {}) {
        this.revisarAcceso();
        if (!fresco && this.cache && this.ahora() - this.cache.leidoEn < VIGENCIA_MS) return this.cache;
        this.cache = { colas: await this.mikrotik.leerColas(), leidoEn: this.ahora() };
        return this.cache;
    }

    async panel({ fresco = false } = {}) {
        const { colas, leidoEn } = await this.leerColas({ fresco });
        const clientes = await this.repo.clientes();
        let router = null;
        let morosos = null;
        try {
            router = await this.mikrotik.identidad();
            morosos = (await this.mikrotik.leerLista(LISTA_MOROSOS)).length;
        } catch (error) {
            console.error('No se pudieron leer los datos del MikroTik:', /** @type {Error} */ (error).message);
        }
        const vinculados = new Set();
        const comparacion = compararColas({ colas, clientes });
        comparacion.colas.forEach((c) => c.cliente && vinculados.add(c.cliente.id));
        return {
            ...comparacion,
            router,
            morosos,
            leidoEn: new Date(leidoEn),
            clientesParaUnir: clientes
                .filter((c) => !vinculados.has(c.id))
                .map((c) => ({ id: c.id, nombre: `${c.nombre} ${c.apellido}`, ip: c.ip }))
        };
    }

    /**
     * Guarda en el cliente la IP de una cola del MikroTik.
     * @param {number} clienteId
     * @param {unknown} ip
     */
    async unirCliente(clienteId, ip) {
        const texto = String(ip ?? '').trim();
        if (!ipDeClienteValida(texto)) throw new ErrorMikrotikServicio('IP no válida', 400);
        const { colas } = await this.leerColas();
        if (!colas.some((c) => ipDeTarget(c.target) === texto)) {
            throw new ErrorMikrotikServicio('Esa IP no está en ninguna cola del MikroTik', 404);
        }
        const cliente = await this.repo.cliente(clienteId);
        if (!cliente) throw new ErrorMikrotikServicio('Cliente no encontrado', 404);
        const otro = await this.repo.clienteConIp(texto, clienteId);
        if (otro) throw new ErrorMikrotikServicio(`La IP ${texto} ya la tiene ${otro.nombre} ${otro.apellido}`, 409);
        const antes = cliente.ip || null;
        await this.repo.guardarIp(clienteId, texto);
        return { cliente: `${cliente.nombre} ${cliente.apellido}`, ip: texto, antes };
    }

    /**
     * Hace ping desde el MikroTik a la IP del cliente (o la de su ONU).
     * @param {number} clienteId
     */
    async ping(clienteId) {
        this.revisarAcceso();
        const cliente = await this.repo.ipParaPing(clienteId);
        if (!cliente) throw new ErrorMikrotikServicio('Cliente no encontrado', 404);
        const ip = cliente.ip || cliente.ip_onu;
        if (!ip) throw new ErrorMikrotikServicio('El cliente no tiene IP guardada', 400);
        if (!ipDeClienteValida(ip)) throw new ErrorMikrotikServicio(`La IP ${ip} no es de la red de clientes`, 400);
        if (this.pingsEnCurso.has(clienteId)) throw new ErrorMikrotikServicio('Ya hay un ping en curso para este cliente', 429);
        this.pingsEnCurso.add(clienteId);
        try {
            return { ip, ...resumenPing(await this.mikrotik.ping(ip)) };
        } catch (error) {
            if (/not enough permissions/i.test(/** @type {Error} */ (error).message)) {
                throw new ErrorMikrotikServicio('El usuario del MikroTik no tiene permiso para hacer ping (falta la política "test" en su grupo).', 403);
            }
            throw error;
        } finally {
            this.pingsEnCurso.delete(clienteId);
        }
    }

    /** Quita la IP guardada del cliente (no toca el MikroTik). @param {number} clienteId */
    async quitarIp(clienteId) {
        if (this.enModoDemo()) throw new ErrorMikrotikServicio('El MikroTik no está disponible en la cuenta demo.', 403);
        const guardado = await this.repo.guardarIp(clienteId, null);
        if (!guardado) throw new ErrorMikrotikServicio('Cliente no encontrado', 404);
    }
}

module.exports = { MikrotikService, ErrorMikrotikServicio };
