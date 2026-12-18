// @ts-check

class OnuRepository {
    /** @param {import('mysql2/promise').Pool} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /** ONUs vinculadas con el nombre de su cliente. */
    async vinculos() {
        const [filas] = await this.conexion.query(`
            SELECT o.*, c.nombre, c.apellido
            FROM onus o JOIN clientes c ON c.id = o.cliente_id`);
        return /** @type {any[]} */ (filas);
    }

    /** Clientes para elegir al vincular o registrar una ONU. */
    async clientes() {
        const [filas] = await this.conexion.query(
            'SELECT id, nombre, apellido, ip, estado FROM clientes ORDER BY nombre, apellido');
        return /** @type {any[]} */ (filas);
    }

    /** @param {number} clienteId */
    async cliente(clienteId) {
        const [filas] = await this.conexion.query(
            'SELECT id, nombre, apellido, ip FROM clientes WHERE id = ?', [clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }

    /** @param {number} clienteId */
    async onuDeCliente(clienteId) {
        const [filas] = await this.conexion.query('SELECT * FROM onus WHERE cliente_id = ?', [clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }

    /** IPs guardadas en los clientes, para no repetirlas. */
    async ipsDeClientes() {
        const [filas] = await this.conexion.query('SELECT id, ip FROM clientes WHERE ip IS NOT NULL');
        return /** @type {{ id: number, ip: string }[]} */ (filas);
    }

    /** Perfil y método de IP usados antes, del más nuevo al más viejo. */
    async historialMetodos() {
        const [filas] = await this.conexion.query(
            "SELECT perfil, modelo, metodo_ip FROM onus WHERE metodo_ip <> 'puente' ORDER BY created_at DESC, id DESC");
        return /** @type {any[]} */ (filas);
    }

    /**
     * Vincula una ONU con un cliente. Si la ONU o el cliente ya tenían otro
     * vínculo, se reemplaza.
     * @param {{ clienteId: number, pon: string, onuId: number, sn: string, perfil: string | null,
     *           modelo: string | null, metodoIp: string, ip: string | null, origen: string, usuario: string | null }} datos
     */
    async vincular(datos) {
        await this.conexion.query('DELETE FROM onus WHERE sn = ? OR cliente_id = ?', [datos.sn, datos.clienteId]);
        await this.conexion.query(`
            INSERT INTO onus (cliente_id, pon, onu_id, sn, perfil, modelo, metodo_ip, ip, origen, usuario_nombre)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [datos.clienteId, datos.pon, datos.onuId, datos.sn, datos.perfil, datos.modelo,
            datos.metodoIp, datos.ip, datos.origen, datos.usuario]);
    }

    /** @param {number} clienteId */
    async desvincular(clienteId) {
        const [resultado] = await this.conexion.query('DELETE FROM onus WHERE cliente_id = ?', [clienteId]);
        return /** @type {any} */ (resultado).affectedRows > 0;
    }

    /** @param {number} clienteId @param {string | null} ip */
    async guardarIpCliente(clienteId, ip) {
        await this.conexion.query('UPDATE clientes SET ip = ? WHERE id = ?', [ip, clienteId]);
    }
}

module.exports = { OnuRepository };
