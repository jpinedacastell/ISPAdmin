const pool = require('../config/database');

async function existeColumna() {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'config_sistema' AND COLUMN_NAME = 'cortes_habilitados'
    `);
    return columnas.length > 0;
}

// Interruptor de la función de cortes y reconexiones. Empieza apagado.
exports.up = async () => {
    try {
        if (!(await existeColumna())) {
            await pool.query('ALTER TABLE config_sistema ADD COLUMN cortes_habilitados TINYINT(1) NOT NULL DEFAULT 0');
        }
        console.log('Migración 014_config_cortes_habilitados completada');
    } catch (error) {
        console.error('Error en migración 014_config_cortes_habilitados:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna()) {
            await pool.query('ALTER TABLE config_sistema DROP COLUMN cortes_habilitados');
        }
        console.log('Rollback de 014_config_cortes_habilitados completado');
    } catch (error) {
        console.error('Error en rollback 014_config_cortes_habilitados:', error);
        throw error;
    }
};
