const pool = require('../config/database');

async function existeColumna(columna) {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clientes' AND COLUMN_NAME = ?
    `, [columna]);
    return columnas.length > 0;
}

// Coordenadas de la casa del cliente para el mapa
exports.up = async () => {
    try {
        if (!(await existeColumna('latitud'))) {
            await pool.query('ALTER TABLE clientes ADD COLUMN latitud DECIMAL(9,6) NULL');
        }
        if (!(await existeColumna('longitud'))) {
            await pool.query('ALTER TABLE clientes ADD COLUMN longitud DECIMAL(9,6) NULL');
        }
        console.log('Migración 013_clientes_ubicacion completada');
    } catch (error) {
        console.error('Error en migración 013_clientes_ubicacion:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna('longitud')) await pool.query('ALTER TABLE clientes DROP COLUMN longitud');
        if (await existeColumna('latitud')) await pool.query('ALTER TABLE clientes DROP COLUMN latitud');
        console.log('Rollback de 013_clientes_ubicacion completado');
    } catch (error) {
        console.error('Error en rollback 013_clientes_ubicacion:', error);
        throw error;
    }
};
