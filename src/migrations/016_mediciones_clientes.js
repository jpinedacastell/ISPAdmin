const pool = require('../config/database');

// Historial de señal de la ONU y tráfico de la cola de cada cliente (cada 5 minutos)
exports.up = async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS mediciones_clientes (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                cliente_id INT NOT NULL,
                medido_en DATETIME NOT NULL,
                rx DECIMAL(5,2) NULL,
                temperatura DECIMAL(5,1) NULL,
                en_linea TINYINT(1) NULL,
                contador_subida BIGINT UNSIGNED NULL,
                contador_bajada BIGINT UNSIGNED NULL,
                bytes_subida BIGINT UNSIGNED NULL,
                bytes_bajada BIGINT UNSIGNED NULL,
                bps_subida BIGINT UNSIGNED NULL,
                bps_bajada BIGINT UNSIGNED NULL,
                INDEX idx_mediciones_cliente_fecha (cliente_id, medido_en),
                INDEX idx_mediciones_fecha (medido_en),
                CONSTRAINT fk_mediciones_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
            )
        `);
        console.log('Migración 016_mediciones_clientes completada');
    } catch (error) {
        console.error('Error en migración 016_mediciones_clientes:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        await pool.query('DROP TABLE IF EXISTS mediciones_clientes');
        console.log('Rollback de 016_mediciones_clientes completado');
    } catch (error) {
        console.error('Error en rollback 016_mediciones_clientes:', error);
        throw error;
    }
};
