const pool = require('../config/database');

// Solo estas columnas se pueden cambiar desde el modelo; las JSON se guardan como texto
const COLUMNAS_EDITABLES = ['monto', 'fecha_vencimiento', 'prorroga', 'descuentos', 'descuento_porcentaje', 'descuento_monto', 'motivo_descuento', 'estado'];
const COLUMNAS_JSON = ['prorroga', 'descuentos'];

const facturaModel = {
    findById: async (id) => {
        try {
            const [results] = await pool.query(`
                SELECT 
                    f.*, 
                    c.nombre as cliente_nombre,
                    c.apellido as cliente_apellido,
                    c.dni as cliente_dni,
                    c.email as cliente_email,
                    c.telefono as cliente_telefono,
                    c.direccion as cliente_direccion,
                    p.nombre as plan_nombre,
                    p.velocidad_descarga,
                    p.velocidad_subida,
                    p.descripcion as plan_descripcion
                FROM facturas f
                INNER JOIN clientes c ON f.cliente_id = c.id
                INNER JOIN planes p ON f.plan_id = p.id
                WHERE f.id = ?`, [id]);

            const factura = results[0];
            if (factura) {
                // Convertir campos JSON de string a objeto si son strings
                if (typeof factura.descuentos === 'string') {
                    factura.descuentos = JSON.parse(factura.descuentos);
                }
                if (typeof factura.prorroga === 'string') {
                    factura.prorroga = JSON.parse(factura.prorroga);
                }
            }
            return factura;
        } catch (error) {
            console.error('Error en findById:', error);
            console.error('Stack trace:', error.stack);
            throw error;
        }
    },

    findByIdAndUpdate: async (id, cambios) => {
        const columnas = Object.keys(cambios).filter((columna) => COLUMNAS_EDITABLES.includes(columna));
        if (columnas.length === 0) {
            throw new Error('No hay columnas válidas para actualizar');
        }

        const valores = columnas.map((columna) => (
            COLUMNAS_JSON.includes(columna) && cambios[columna] !== null
                ? JSON.stringify(cambios[columna])
                : cambios[columna]
        ));

        const [result] = await pool.query(
            `UPDATE facturas SET ${columnas.map((columna) => `${columna} = ?`).join(', ')} WHERE id = ?`,
            [...valores, id]
        );
        return result;
    }
};

module.exports = facturaModel;
