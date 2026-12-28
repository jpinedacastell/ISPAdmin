// @ts-check

class MikrotikRepository {
    /** @param {import('mysql2/promise').Pool} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /** Clientes con su IP fija, para unirlos con las colas. */
    async clientes() {
        const [filas] = await this.conexion.query(
            'SELECT id, nombre, apellido, ip, estado FROM clientes ORDER BY nombre, apellido');
        return /** @type {any[]} */ (filas);
    }

    /** @param {number} clienteId */
    async cliente(clienteId) {
        const [filas] = await this.conexion.query('SELECT id, nombre, apellido, ip FROM clientes WHERE id = ?', [clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }

    /** IP del cliente y, si no tiene, la de su ONU. @param {number} clienteId */
    async ipParaPing(clienteId) {
        const [filas] = await this.conexion.query(`
            SELECT c.id, c.ip, o.ip AS ip_onu
            FROM clientes c LEFT JOIN onus o ON o.cliente_id = c.id
            WHERE c.id = ?`, [clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }

    /** Otro cliente que ya tenga esa IP. @param {string} ip @param {number} clienteId */
    async clienteConIp(ip, clienteId) {
        const [filas] = await this.conexion.query(
            'SELECT id, nombre, apellido FROM clientes WHERE ip = ? AND id <> ? LIMIT 1', [ip, clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }

    /** @param {number} clienteId @param {string | null} ip */
    async guardarIp(clienteId, ip) {
        const [resultado] = await this.conexion.query('UPDATE clientes SET ip = ? WHERE id = ?', [ip, clienteId]);
        return /** @type {any} */ (resultado).affectedRows > 0;
    }
}

module.exports = { MikrotikRepository };
