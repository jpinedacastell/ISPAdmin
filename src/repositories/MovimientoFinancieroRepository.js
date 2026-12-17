// @ts-check

class MovimientoFinancieroRepository {
    /** @param {import('mysql2/promise').Pool | import('mysql2/promise').PoolConnection} conexion */
    constructor(conexion) {
        this.conexion = conexion;
    }

    /**
     * @param {{ tipo: string, monto: any, descripcion: string, fecha: any, categoria: any, usuarioId: any, usuarioNombre: any }} movimiento
     */
    async registrar({ tipo, monto, descripcion, fecha, categoria, usuarioId, usuarioNombre }) {
        await this.conexion.query(
            `INSERT INTO movimientos_financieros 
                (tipo, monto, descripcion, fecha, categoria, usuario_id, usuario_nombre) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [tipo, monto, descripcion, fecha, categoria, usuarioId, usuarioNombre]
        );
    }

    /** Ingreso por el cobro de una factura */
    async registrarPagoDeFactura({ monto, descripcion, clienteId, facturaId, usuarioId, usuarioNombre }) {
        await this.conexion.query(
            `INSERT INTO movimientos_financieros 
                    (tipo, monto, descripcion, cliente_id, factura_id, usuario_id, usuario_nombre) 
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
            ['ingreso', monto, descripcion, clienteId, facturaId, usuarioId, usuarioNombre]
        );
    }

    /** Cada pago o abono de una factura, del más antiguo al más reciente */
    async pagosDeFactura(facturaId) {
        const [pagos] = await this.conexion.query(`
            SELECT id, monto, fecha, usuario_nombre
            FROM movimientos_financieros
            WHERE factura_id = ?
              AND tipo = 'ingreso'
            ORDER BY fecha ASC, id ASC
        `, [facturaId]);
        return pagos;
    }
}

module.exports = { MovimientoFinancieroRepository };
