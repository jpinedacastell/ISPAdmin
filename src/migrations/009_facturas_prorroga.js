const pool = require('../config/database');

async function existeColumna() {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'facturas'
          AND COLUMN_NAME = 'prorroga'
    `);
    return columnas.length > 0;
}

// Historial de prórrogas de la factura: [{ dias, motivo, fecha }]
exports.up = async () => {
    try {
        if (!(await existeColumna())) {
            await pool.query("ALTER TABLE facturas ADD COLUMN prorroga JSON NULL COMMENT 'Prórrogas aplicadas a la factura'");
        }
        console.log('Migración 009_facturas_prorroga completada');
    } catch (error) {
        console.error('Error en migración 009_facturas_prorroga:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna()) {
            await pool.query('ALTER TABLE facturas DROP COLUMN prorroga');
        }
        console.log('Rollback de 009_facturas_prorroga completado');
    } catch (error) {
        console.error('Error en rollback 009_facturas_prorroga:', error);
        throw error;
    }
};
