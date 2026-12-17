const pool = require('../config/database');

async function existeColumna() {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'movimientos_financieros'
          AND COLUMN_NAME = 'comprobante_archivo'
    `);
    return columnas.length > 0;
}

// Nombre del archivo del comprobante (foto o PDF de la transferencia) de cada pago
exports.up = async () => {
    try {
        if (!(await existeColumna())) {
            await pool.query("ALTER TABLE movimientos_financieros ADD COLUMN comprobante_archivo VARCHAR(120) NULL COMMENT 'Comprobante de transferencia guardado en uploads/comprobantes'");
        }
        console.log('Migración 010_movimientos_comprobante completada');
    } catch (error) {
        console.error('Error en migración 010_movimientos_comprobante:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna()) {
            await pool.query('ALTER TABLE movimientos_financieros DROP COLUMN comprobante_archivo');
        }
        console.log('Rollback de 010_movimientos_comprobante completado');
    } catch (error) {
        console.error('Error en rollback 010_movimientos_comprobante:', error);
        throw error;
    }
};
