const pool = require('../config/database');

exports.up = async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS notas_cliente (
                id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                cliente_id INT NOT NULL,
                nota TEXT NOT NULL,
                fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                KEY idx_notas_cliente (cliente_id),
                CONSTRAINT fk_notas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes (id) ON DELETE CASCADE
            )
        `);
        console.log('Migración 008_notas_cliente completada');
    } catch (error) {
        console.error('Error en migración 008_notas_cliente:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        await pool.query('DROP TABLE IF EXISTS notas_cliente');
        console.log('Rollback de 008_notas_cliente completado');
    } catch (error) {
        console.error('Error en rollback 008_notas_cliente:', error);
        throw error;
    }
};
