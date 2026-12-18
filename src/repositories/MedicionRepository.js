// @ts-check

// Honduras está en UTC-6 todo el año; las fechas se guardan en UTC
const HORAS_HONDURAS = 6;

class MedicionRepository {
    /** @param {import('mysql2/promise').Pool} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /** Clientes que tienen IP o una ONU vinculada. */
    async clientesParaMedir() {
        const [filas] = await this.conexion.query(`
            SELECT c.id, c.ip, o.pon, o.onu_id
            FROM clientes c LEFT JOIN onus o ON o.cliente_id = c.id
            WHERE c.ip IS NOT NULL OR o.id IS NOT NULL`);
        return /** @type {any[]} */ (filas);
    }

    /** Última lectura de los contadores de cada cliente. */
    async ultimosContadores() {
        const [filas] = await this.conexion.query(`
            SELECT m.cliente_id, m.contador_subida, m.contador_bajada, m.medido_en
            FROM mediciones_clientes m
            JOIN (SELECT cliente_id, MAX(id) AS id FROM mediciones_clientes
                  WHERE contador_bajada IS NOT NULL GROUP BY cliente_id) u ON u.id = m.id`);
        const mapa = new Map();
        for (const f of /** @type {any[]} */ (filas)) {
            mapa.set(f.cliente_id, {
                contador_subida: Number(f.contador_subida),
                contador_bajada: Number(f.contador_bajada),
                medido_en: f.medido_en
            });
        }
        return mapa;
    }

    /** @param {any[]} filas */
    async guardar(filas) {
        if (!filas.length) return;
        await this.conexion.query(`
            INSERT INTO mediciones_clientes
                (cliente_id, medido_en, rx, temperatura, en_linea, contador_subida, contador_bajada,
                 bytes_subida, bytes_bajada, bps_subida, bps_bajada)
            VALUES ?`, [filas.map((f) => [
            f.clienteId, f.medidoEn, f.rx, f.temperatura, f.enLinea === null ? null : Number(f.enLinea),
            f.contadorSubida, f.contadorBajada, f.bytesSubida, f.bytesBajada, f.bpsSubida, f.bpsBajada
        ])]);
    }

    /** @param {number} dias */
    async borrarAnteriores(dias) {
        const [resultado] = await this.conexion.query(
            'DELETE FROM mediciones_clientes WHERE medido_en < UTC_TIMESTAMP() - INTERVAL ? DAY', [dias]);
        return /** @type {any} */ (resultado).affectedRows || 0;
    }

    /**
     * Puntos promediados cada `segundosPorPunto` desde `desde`.
     * @param {number} clienteId @param {Date} desde @param {number} segundosPorPunto
     */
    async serie(clienteId, desde, segundosPorPunto) {
        const [filas] = await this.conexion.query(`
            SELECT FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(medido_en) / ?) * ?) AS desde,
                   AVG(rx) AS rx, AVG(bps_bajada) AS bps_bajada, AVG(bps_subida) AS bps_subida
            FROM mediciones_clientes
            WHERE cliente_id = ? AND medido_en >= ?
            GROUP BY FLOOR(UNIX_TIMESTAMP(medido_en) / ?)
            ORDER BY desde`, [segundosPorPunto, segundosPorPunto, clienteId, desde, segundosPorPunto]);
        return /** @type {any[]} */ (filas);
    }

    /** Bytes por día (hora de Honduras). @param {number} clienteId @param {Date} desde */
    async consumoPorDia(clienteId, desde) {
        const [filas] = await this.conexion.query(`
            SELECT DATE_FORMAT(medido_en - INTERVAL ${HORAS_HONDURAS} HOUR, '%Y-%m-%d') AS dia,
                   SUM(bytes_subida) AS bytes_subida, SUM(bytes_bajada) AS bytes_bajada
            FROM mediciones_clientes
            WHERE cliente_id = ? AND medido_en >= ? AND bytes_bajada IS NOT NULL
            GROUP BY dia ORDER BY dia`, [clienteId, desde]);
        return /** @type {any[]} */ (filas);
    }

    /** Velocidad del plan del cliente, para la línea de referencia. @param {number} clienteId */
    async planDeCliente(clienteId) {
        const [filas] = await this.conexion.query(`
            SELECT p.velocidad_descarga, p.velocidad_subida
            FROM cliente_plan cp JOIN planes p ON p.id = cp.plan_id
            WHERE cp.cliente_id = ? AND cp.fecha_fin IS NULL
            ORDER BY cp.id DESC LIMIT 1`, [clienteId]);
        return /** @type {any[]} */ (filas)[0] || null;
    }
}

module.exports = { MedicionRepository };
