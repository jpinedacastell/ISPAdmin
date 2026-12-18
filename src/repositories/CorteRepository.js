// @ts-check

// Saldo que le falta pagar a una factura (mismo cálculo que el estado de pago)
const SALDO = `GREATEST((f.monto - COALESCE(f.descuento_monto, 0)) - COALESCE(f.monto_pagado, 0) - COALESCE(f.credito_aplicado, 0), 0)`;

class CorteRepository {
    /** @param {import('mysql2/promise').Pool | import('mysql2/promise').PoolConnection} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /**
     * Clientes con contrato vigente (o con el servicio cortado) y su deuda
     * vencida a la fecha `hoy`.
     * @param {string} hoy YYYY-MM-DD
     */
    async clientesConDeuda(hoy) {
        const [filas] = await this.conexion.query(`
            SELECT c.id, c.nombre, c.apellido, c.telefono, c.servicio,
                   DATE_FORMAT(c.fecha_corte, '%Y-%m-%dT%H:%i:%sZ') AS fecha_corte,
                   DATE_FORMAT(MIN(CASE WHEN ${SALDO} > 0 THEN f.fecha_vencimiento END), '%Y-%m-%d') AS vencimiento_mas_antiguo,
                   COALESCE(SUM(${SALDO}), 0) AS deuda_vencida,
                   COUNT(CASE WHEN ${SALDO} > 0 THEN f.id END) AS facturas_vencidas
            FROM clientes c
            LEFT JOIN facturas f ON f.cliente_id = c.id
                 AND f.estado <> 'pagada'
                 AND f.fecha_vencimiento < ?
            WHERE c.servicio = 'cortado'
               OR EXISTS (SELECT 1 FROM cliente_plan cp
                          WHERE cp.cliente_id = c.id AND cp.activo = 1 AND cp.fecha_fin IS NULL)
            GROUP BY c.id
            ORDER BY c.id`, [hoy]);
        return /** @type {any[]} */ (filas);
    }

    async diasGracia() {
        const [filas] = await this.conexion.query('SELECT dias_gracia_corte FROM config_facturacion ORDER BY id LIMIT 1');
        const fila = /** @type {any[]} */ (filas)[0];
        return fila ? Number(fila.dias_gracia_corte) : 5;
    }

    /** @param {number} clienteId */
    async servicioDe(clienteId) {
        const [filas] = await this.conexion.query('SELECT id, nombre, apellido, servicio FROM clientes WHERE id = ? FOR UPDATE', [clienteId]);
        return /** @type {any[]} */ (filas)[0] ?? null;
    }

    /**
     * @param {number} clienteId
     * @param {'activo' | 'cortado'} servicio
     */
    async cambiarServicio(clienteId, servicio) {
        await this.conexion.query(
            'UPDATE clientes SET servicio = ?, fecha_corte = ? WHERE id = ?',
            [servicio, servicio === 'cortado' ? new Date() : null, clienteId]
        );
    }

    /**
     * @param {{ clienteId: number, accion: 'corte' | 'reconexion', motivo: string | null, deuda: number, usuarioId: number | null, usuarioNombre: string | null }} r
     */
    async registrar({ clienteId, accion, motivo, deuda, usuarioId, usuarioNombre }) {
        await this.conexion.query(
            `INSERT INTO cortes_servicio (cliente_id, accion, motivo, deuda, usuario_id, usuario_nombre)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [clienteId, accion, motivo, deuda, usuarioId, usuarioNombre]
        );
    }

    /** Deuda vencida de un cliente a la fecha `hoy`. */
    async deudaVencida(clienteId, hoy) {
        const [filas] = await this.conexion.query(`
            SELECT COALESCE(SUM(${SALDO}), 0) AS deuda
            FROM facturas f
            WHERE f.cliente_id = ? AND f.estado <> 'pagada' AND f.fecha_vencimiento < ?`, [clienteId, hoy]);
        return Number(/** @type {any[]} */ (filas)[0]?.deuda ?? 0);
    }

    /** Últimos cortes y reconexiones (de un cliente o de todos). */
    async historial({ clienteId = null, limite = 30 } = {}) {
        const [filas] = await this.conexion.query(`
            SELECT h.id, h.cliente_id, h.accion, h.motivo, h.deuda, h.usuario_nombre,
                   DATE_FORMAT(h.fecha, '%Y-%m-%dT%H:%i:%sZ') AS fecha,
                   c.nombre, c.apellido
            FROM cortes_servicio h
            JOIN clientes c ON c.id = h.cliente_id
            ${clienteId ? 'WHERE h.cliente_id = ?' : ''}
            ORDER BY h.fecha DESC, h.id DESC
            LIMIT ?`, clienteId ? [clienteId, limite] : [limite]);
        return /** @type {any[]} */ (filas);
    }
}

module.exports = { CorteRepository };
