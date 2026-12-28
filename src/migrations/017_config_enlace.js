const pool = require('../config/database');

async function existeColumna() {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'config_sistema' AND COLUMN_NAME = 'enlace_mbps'
    `);
    return columnas.length > 0;
}

// Capacidad del enlace a internet, para compararla con el tráfico total de la red
exports.up = async () => {
    try {
        if (!(await existeColumna())) {
            await pool.query('ALTER TABLE config_sistema ADD COLUMN enlace_mbps INT UNSIGNED NULL');
        }
        console.log('Migración 017_config_enlace completada');
    } catch (error) {
        console.error('Error en migración 017_config_enlace:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna()) {
            await pool.query('ALTER TABLE config_sistema DROP COLUMN enlace_mbps');
        }
        console.log('Rollback de 017_config_enlace completado');
    } catch (error) {
        console.error('Error en rollback 017_config_enlace:', error);
        throw error;
    }
};
