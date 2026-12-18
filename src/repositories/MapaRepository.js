// @ts-check

// Saldo que le falta pagar a una factura (mismo cálculo que el estado de pago)
const SALDO = `GREATEST((f.monto - COALESCE(f.descuento_monto, 0)) - COALESCE(f.monto_pagado, 0) - COALESCE(f.credito_aplicado, 0), 0)`;

class MapaRepository {
    /** @param {import('mysql2/promise').Pool} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /** Todos los clientes con su plan vigente, ubicación y facturas sin pagar. */
    async clientesParaMapa() {
        const [filas] = await this.conexion.query(`
            SELECT c.id, c.nombre, c.apellido, c.telefono, c.direccion, c.latitud, c.longitud,
                   p.nombre AS plan_nombre, cp.activo AS plan_activo,
                   COALESCE(SUM(CASE WHEN f.estado <> 'pagada' THEN ${SALDO} END), 0) AS saldo_pendiente,
                   COUNT(CASE WHEN f.estado = 'vencida' THEN 1 END) AS facturas_vencidas,
                   COUNT(CASE WHEN f.estado = 'pendiente' THEN 1 END) AS facturas_pendientes
            FROM clientes c
            LEFT JOIN cliente_plan cp ON cp.id = (
                SELECT MAX(x.id) FROM cliente_plan x WHERE x.cliente_id = c.id AND x.fecha_fin IS NULL)
            LEFT JOIN planes p ON p.id = cp.plan_id
            LEFT JOIN facturas f ON f.cliente_id = c.id
            GROUP BY c.id
            ORDER BY c.nombre, c.apellido`);
        return /** @type {any[]} */ (filas);
    }

    /**
     * @param {number} clienteId
     * @param {number | null} latitud
     * @param {number | null} longitud
     * @returns {Promise<boolean>} false si el cliente no existe
     */
    async guardarUbicacion(clienteId, latitud, longitud) {
        const [resultado] = await this.conexion.query(
            'UPDATE clientes SET latitud = ?, longitud = ? WHERE id = ?',
            [latitud, longitud, clienteId]
        );
        return /** @type {any} */ (resultado).affectedRows > 0;
    }
}

module.exports = { MapaRepository };
