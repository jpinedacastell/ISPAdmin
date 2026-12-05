// @ts-check

// Datos que necesita el modelo de riesgo de atraso. Aplica los mismos filtros
// que el ETL de ciencia-datos para que la app vea lo mismo que vio el modelo.
class RiesgoRepository {
    /** @param {import('mysql2/promise').Pool} pool */
    constructor(pool) {
        this.pool = pool;
    }

    /** Clientes con un plan vigente, activo o suspendido */
    async clientesConPlanVigente() {
        const [filas] = await this.pool.query(`
            SELECT c.id, c.nombre, c.apellido, c.telefono,
                   cp.activo AS servicio_activo, p.nombre AS plan, p.precio
            FROM clientes c
            JOIN cliente_plan cp ON cp.id = (
                SELECT MAX(x.id) FROM cliente_plan x WHERE x.cliente_id = c.id AND x.fecha_fin IS NULL)
            JOIN planes p ON p.id = cp.plan_id
            ORDER BY c.id`);
        return /** @type {any[]} */ (filas);
    }

    /**
     * Facturas de todos los clientes. Si la factura no guardó la fecha de pago,
     * se toma la del ingreso registrado en movimientos_financieros.
     * Se excluyen las de descuento total y las cargadas tiempo después del mes facturado.
     */
    async historialFacturas() {
        const [filas] = await this.pool.query(`
            SELECT f.cliente_id,
                   DATE_FORMAT(f.mes_facturado, '%Y-%m-%d') AS mes_facturado,
                   DATE_FORMAT(f.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento,
                   CASE WHEN f.estado = 'pagada' THEN DATE_FORMAT(COALESCE(f.fecha_pago,
                       (SELECT MIN(DATE(m.fecha)) FROM movimientos_financieros m
                         WHERE m.factura_id = f.id AND m.tipo = 'ingreso')), '%Y-%m-%d') END AS fecha_pago,
                   f.monto - f.descuento_monto AS saldo
            FROM facturas f
            WHERE (f.metodo_pago IS NULL OR f.metodo_pago <> 'Descuento 100%')
              AND DATEDIFF(f.fecha_emision, f.mes_facturado) <= 31
            ORDER BY f.cliente_id, f.mes_facturado`);
        return /** @type {any[]} */ (filas);
    }
}

module.exports = { RiesgoRepository };
