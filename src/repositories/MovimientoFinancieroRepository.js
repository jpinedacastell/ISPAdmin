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
    async registrarPagoDeFactura({ monto, descripcion, clienteId, facturaId, usuarioId, usuarioNombre, comprobanteArchivo = null }) {
        await this.conexion.query(
            `INSERT INTO movimientos_financieros 
                    (tipo, monto, descripcion, cliente_id, factura_id, usuario_id, usuario_nombre, comprobante_archivo) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ['ingreso', monto, descripcion, clienteId, facturaId, usuarioId, usuarioNombre, comprobanteArchivo]
        );
    }

    /** Pago que tiene guardado ese comprobante (para revisar que exista antes de mostrarlo) */
    async pagoConComprobante(archivo) {
        const [pagos] = await this.conexion.query(
            'SELECT id, factura_id FROM movimientos_financieros WHERE comprobante_archivo = ? LIMIT 1',
            [archivo]
        );
        return pagos[0];
    }

    /** Cada pago o abono de una factura, del más antiguo al más reciente */
    async pagosDeFactura(facturaId) {
        const [pagos] = await this.conexion.query(`
            SELECT id, monto, fecha, usuario_nombre, comprobante_archivo
            FROM movimientos_financieros
            WHERE factura_id = ?
              AND tipo = 'ingreso'
            ORDER BY fecha ASC, id ASC
        `, [facturaId]);
        return pagos;
    }

    /** Pagos de todas las facturas de un cliente, con el número de factura */
    async pagosDeCliente(clienteId) {
        const [pagos] = await this.conexion.query(`
            SELECT m.id, m.factura_id, m.monto, m.fecha, m.comprobante_archivo, f.numero_factura
            FROM movimientos_financieros m
            LEFT JOIN facturas f ON f.id = m.factura_id
            WHERE m.cliente_id = ?
              AND m.tipo = 'ingreso'
              AND m.factura_id IS NOT NULL
            ORDER BY m.fecha ASC, m.id ASC
        `, [clienteId]);
        return pagos;
    }
}

module.exports = { MovimientoFinancieroRepository };
