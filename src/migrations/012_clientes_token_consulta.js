const pool = require('../config/database');

async function existeColumna() {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clientes' AND COLUMN_NAME = 'token_consulta'
    `);
    return columnas.length > 0;
}

// Token del enlace con el que el cliente consulta su saldo sin iniciar sesión
exports.up = async () => {
    try {
        if (!(await existeColumna())) {
            await pool.query('ALTER TABLE clientes ADD COLUMN token_consulta CHAR(32) NULL, ADD UNIQUE KEY uq_clientes_token_consulta (token_consulta)');
        }
        console.log('Migración 012_clientes_token_consulta completada');
    } catch (error) {
        console.error('Error en migración 012_clientes_token_consulta:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        if (await existeColumna()) {
            await pool.query('ALTER TABLE clientes DROP INDEX uq_clientes_token_consulta, DROP COLUMN token_consulta');
        }
        console.log('Rollback de 012_clientes_token_consulta completado');
    } catch (error) {
        console.error('Error en rollback 012_clientes_token_consulta:', error);
        throw error;
    }
};
