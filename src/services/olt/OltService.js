// @ts-check
const {
    parsearConfiguracion, parsearAutoFind, armarListaOnus, estadoOnu, calidadSenal,
    siguienteOnuId, siguientePortId, siguienteIpLibre, segundosEncendida, tiempoLegible
} = require('../../domain/olt/onus');
const {
    METODOS, PERFILES_ONU, VELOCIDADES, descripcionOnu, validarAlta, comandosDeAlta,
    datosParaTecnico, metodosPorPerfil
} = require('../../domain/olt/alta');

class ErrorOltServicio extends Error {
    /** @param {string} mensaje @param {number} estado */
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

// La lectura se refresca sola cada 3 minutos; se usa mientras tenga menos de 5
const VIGENCIA_MS = 5 * 60 * 1000;
const REFRESCO_MS = 3 * 60 * 1000;
const PONS = ['0/1', '0/2', '0/3', '0/4', '0/5', '0/6', '0/7', '0/8'];
// Palabras con las que la consola de la OLT avisa que un comando falló
const FALLO = /(%\s*(unknown|invalid|incomplete|error)|error|fail|not exist|already exist)/i;

class OltService {
    /**
     * @param {{ onuRepository: import('../../repositories/OnuRepository').OnuRepository,
     *           olt: any, enTransaccion: Function, enModoDemo: () => boolean, ahora?: () => number }} deps
     */
    constructor({ onuRepository, olt, enTransaccion, enModoDemo, ahora = Date.now }) {
        this.onus = onuRepository;
        this.olt = olt;
        this.enTransaccion = enTransaccion;
        this.enModoDemo = enModoDemo;
        this.ahora = ahora;
        /** @type {{ configuracion: any[], snmp: Record<string, any>, leidoEn: number } | null} */
        this.cache = null;
        /** @type {Promise<any> | null} */
        this.leyendo = null;
    }

    /** La cuenta demo nunca habla con la OLT real. */
    revisarAcceso() {
        if (this.enModoDemo()) throw new ErrorOltServicio('La OLT no está disponible en la cuenta demo.', 403);
        if (!this.olt.configurada()) throw new ErrorOltServicio('Falta configurar la OLT en el servidor.', 503);
    }

    /** Configuración actual de la OLT, leída por consola. */
    async leerConfiguracion() {
        this.revisarAcceso();
        const [salida] = await this.olt.leerConsola(['show running-config']);
        return parsearConfiguracion(salida);
    }

    /** Lee la configuración y la señal de la OLT. Guarda la lectura un minuto. */
    async leerOlt({ fresco = false } = {}) {
        this.revisarAcceso();
        if (!fresco && this.cache && this.ahora() - this.cache.leidoEn < VIGENCIA_MS) return this.cache;
        // Si ya hay una lectura en camino, se espera esa en vez de abrir otra sesión
        if (!this.leyendo) {
            this.leyendo = this.leerTodo().finally(() => { this.leyendo = null; });
        }
        return this.leyendo;
    }

    async leerTodo() {
        const configuracion = await this.leerConfiguracion();
        let snmp = {};
        try {
            snmp = await this.olt.leerSnmp(configuracion.map((o) => `${o.pon}:${o.onuId}`));
        } catch (error) {
            // Sin SNMP igual se muestra la lista, solo sin señal ni estado
            console.error('No se pudo leer la OLT por SNMP:', /** @type {Error} */ (error).message);
        }
        this.cache = { configuracion, snmp, leidoEn: this.ahora() };
        return this.cache;
    }

    /**
     * Lee la OLT en segundo plano cada cierto tiempo para que /olt abra rápido.
     * Devuelve una función para detenerlo.
     */
    mantenerActualizado(cadaMs = REFRESCO_MS) {
        if (!this.olt.configurada()) return () => {};
        const refrescar = () => this.leerOlt({ fresco: true }).catch((error) => {
            console.error('No se pudo refrescar la lectura de la OLT:', error.message);
        });
        const inicio = setTimeout(refrescar, 15 * 1000);
        const reloj = setInterval(refrescar, cadaMs);
        inicio.unref();
        reloj.unref();
        return () => { clearTimeout(inicio); clearInterval(reloj); };
    }

    async panel({ fresco = false } = {}) {
        const lectura = await this.leerOlt({ fresco });
        const [vinculos, clientes, historial] = await Promise.all([
            this.onus.vinculos(), this.onus.clientes(), this.onus.historialMetodos()
        ]);
        const lista = armarListaOnus({ configuracion: lectura.configuracion, snmp: lectura.snmp, vinculos, clientes });
        const vinculados = new Set(vinculos.map((v) => v.cliente_id));
        return {
            ...lista,
            leidoEn: new Date(lectura.leidoEn),
            clientesLibres: clientes.filter((c) => !vinculados.has(c.id)),
            pons: PONS,
            perfiles: PERFILES_ONU,
            velocidades: VELOCIDADES,
            metodos: METODOS,
            metodosPorPerfil: metodosPorPerfil(historial),
            escritura: this.olt.escrituraHabilitada()
        };
    }

    /** ONUs conectadas a un puerto que todavía no están dadas de alta. */
    async onusNuevas(pon) {
        this.revisarAcceso();
        if (!PONS.includes(pon)) throw new ErrorOltServicio('Puerto PON no válido', 400);
        const salidas = await this.olt.leerConsola(['configure terminal', `interface gpon ${pon}`, 'show onu auto-find']);
        const { configuracion } = await this.leerOlt();
        const registradas = new Set(configuracion.map((o) => o.sn));
        return parsearAutoFind(salidas[2] || '').filter((sn) => !registradas.has(sn));
    }

    /** @param {number} clienteId @param {string} sn @param {string | null} usuario */
    async vincular(clienteId, sn, usuario) {
        const { configuracion, snmp } = await this.leerOlt();
        const onu = configuracion.find((o) => o.sn === String(sn || '').toUpperCase());
        if (!onu) throw new ErrorOltServicio('Esa ONU no está en la OLT', 404);
        const cliente = await this.onus.cliente(clienteId);
        if (!cliente) throw new ErrorOltServicio('Cliente no encontrado', 404);
        const modelo = snmp[`${onu.pon}:${onu.onuId}`]?.modelo;
        await this.enTransaccion(async (/** @type {any} */ repos) => {
            await repos.onus.vincular({
                clienteId, pon: onu.pon, onuId: onu.onuId, sn: onu.sn, perfil: onu.perfil,
                modelo: modelo && modelo !== 'unknown' ? modelo : null,
                metodoIp: onu.modo, ip: onu.ip, origen: 'adminolt', usuario
            });
            if (onu.ip && !cliente.ip) await repos.onus.guardarIpCliente(clienteId, onu.ip);
        });
        return { cliente: `${cliente.nombre} ${cliente.apellido}`, ip: onu.ip };
    }

    /** @param {number} clienteId */
    async desvincular(clienteId) {
        if (this.enModoDemo()) throw new ErrorOltServicio('La OLT no está disponible en la cuenta demo.', 403);
        const borrado = await this.onus.desvincular(clienteId);
        if (!borrado) throw new ErrorOltServicio('Ese cliente no tiene ONU vinculada', 404);
    }

    /**
     * Datos de la ONU de un cliente con su estado en vivo, para la ficha del cliente.
     * Solo pregunta por SNMP por esa ONU, que es rápido.
     */
    async onuDelCliente(clienteId) {
        const vinculo = await this.onus.onuDeCliente(clienteId);
        if (!vinculo) return null;
        this.revisarAcceso();
        const clave = `${vinculo.pon}:${vinculo.onu_id}`;
        let extra = {};
        let leida = true;
        try {
            extra = (await this.olt.leerSnmp([clave]))[clave] || {};
        } catch {
            leida = false;
        }
        // Si en ese lugar ahora hay otra ONU (la movieron o la borraron), se avisa
        const esLaMisma = leida && String(extra.sn || '').toUpperCase() === vinculo.sn;
        const rx = Number(extra.rx);
        return {
            sn: vinculo.sn,
            pon: vinculo.pon,
            onuId: vinculo.onu_id,
            modelo: esLaMisma && extra.modelo && extra.modelo !== 'unknown' ? extra.modelo : vinculo.modelo,
            ip: vinculo.ip,
            metodo: vinculo.metodo_ip,
            estado: !leida ? 'desconocido' : esLaMisma ? estadoOnu(extra.estado) : 'no_esta',
            rx: esLaMisma && Number.isFinite(rx) && rx !== 0 ? rx : null,
            senal: esLaMisma ? calidadSenal(extra.rx) : null,
            encendida: esLaMisma ? tiempoLegible(segundosEncendida(extra.encendida)) : ''
        };
    }

    /** Sugerencia de IP libre: ninguna ONU ni ningún cliente la tiene. */
    async ipSugerida() {
        const { configuracion } = await this.leerOlt();
        const deClientes = await this.onus.ipsDeClientes();
        return siguienteIpLibre([...configuracion.map((o) => o.ip), ...deClientes.map((c) => c.ip)]);
    }

    /**
     * Arma el alta con la OLT recién leída (AdminOLT también puede estar
     * registrando ONUs) y devuelve los comandos sin mandarlos.
     */
    async prepararAlta(datos) {
        this.revisarAcceso();
        const alta = validarAlta(datos);
        if ('error' in alta) throw new ErrorOltServicio(alta.error, 400);
        const configuracion = await this.leerConfiguracion();

        const yaEsta = configuracion.find((o) => o.sn === alta.sn);
        if (yaEsta) throw new ErrorOltServicio(`Esa ONU ya está registrada en ${yaEsta.pon} como ONU ${yaEsta.onuId}`, 409);
        const ipEnOnu = configuracion.find((o) => o.ip === alta.ip);
        if (ipEnOnu) throw new ErrorOltServicio(`La IP ${alta.ip} ya la tiene la ONU ${ipEnOnu.pon}:${ipEnOnu.onuId}`, 409);
        const ipEnCliente = (await this.onus.ipsDeClientes()).find((c) => c.ip === alta.ip && c.id !== alta.clienteId);
        if (ipEnCliente) throw new ErrorOltServicio(`La IP ${alta.ip} ya está asignada a otro cliente`, 409);

        const cliente = await this.onus.cliente(alta.clienteId);
        if (!cliente) throw new ErrorOltServicio('Cliente no encontrado', 404);
        if (await this.onus.onuDeCliente(alta.clienteId)) throw new ErrorOltServicio('Ese cliente ya tiene una ONU vinculada', 409);

        const onuId = siguienteOnuId(configuracion, alta.pon);
        if (!onuId) throw new ErrorOltServicio('Ese puerto ya no tiene espacio para más ONUs', 409);
        const completa = {
            ...alta,
            onuId,
            portid: siguientePortId(configuracion, alta.pon),
            descripcion: descripcionOnu(cliente.nombre, cliente.apellido)
        };
        return {
            alta: completa,
            cliente: `${cliente.nombre} ${cliente.apellido}`,
            comandos: comandosDeAlta(completa),
            tecnico: alta.metodo === 'manual' ? datosParaTecnico(alta.ip) : null,
            escritura: this.olt.escrituraHabilitada()
        };
    }

    /** Manda el alta a la OLT, la guarda y revisa que haya quedado. */
    async registrarAlta(datos, usuario) {
        const preparada = await this.prepararAlta(datos);
        if (!preparada.escritura) {
            throw new ErrorOltServicio('El registro en la OLT todavía está desactivado. Por ahora solo se puede ver la vista previa.', 409);
        }
        const { alta } = preparada;
        const salidas = await this.olt.escribirConsola(['configure terminal', ...preparada.comandos, 'write']);
        const fallo = salidas.find((s) => FALLO.test(s || ''));

        this.cache = null;
        const configuracion = await this.leerConfiguracion();
        const quedo = configuracion.find((o) => o.sn === alta.sn);
        if (!quedo) {
            throw new ErrorOltServicio(`La OLT no aceptó el alta${fallo ? `: ${fallo.trim().split('\n')[0]}` : ''}`, 502);
        }
        await this.enTransaccion(async (/** @type {any} */ repos) => {
            await repos.onus.vincular({
                clienteId: alta.clienteId, pon: quedo.pon, onuId: quedo.onuId, sn: alta.sn, perfil: alta.perfil,
                modelo: null, metodoIp: alta.metodo, ip: alta.ip, origen: 'ispadmin', usuario
            });
            await repos.onus.guardarIpCliente(alta.clienteId, alta.ip);
        });
        return { ...preparada, aviso: fallo ? fallo.trim().split('\n')[0] : null };
    }
}

module.exports = { OltService, ErrorOltServicio };
