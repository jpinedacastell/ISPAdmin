const pool = require('../config/database');

async function existeColumna(tabla, columna) {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
    `, [tabla, columna]);
    return columnas.length > 0;
}

// Estado del servicio de internet de cada cliente (aparte del contrato),
// historial de cortes y reconexiones, y días de gracia antes de cortar
exports.up = async () => {
    try {
        if (!(await existeColumna('clientes', 'servicio'))) {
            await pool.query("ALTER TABLE clientes ADD COLUMN servicio ENUM('activo','cortado') NOT NULL DEFAULT 'activo'");
        }
        if (!(await existeColumna('clientes', 'fecha_corte'))) {
            await pool.query('ALTER TABLE clientes ADD COLUMN fecha_corte DATETIME NULL');
        }
        if (!(await existeColumna('config_facturacion', 'dias_gracia_corte'))) {
            await pool.query("ALTER TABLE config_facturacion ADD COLUMN dias_gracia_corte INT NOT NULL DEFAULT 5 COMMENT 'Días después del vencimiento antes de pasar a la lista de corte'");
        }
        await pool.query(`
            CREATE TABLE IF NOT EXISTS cortes_servicio (
                id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                cliente_id INT NOT NULL,
                accion ENUM('corte','reconexion') NOT NULL,
                motivo VARCHAR(255) NULL,
                deuda DECIMAL(10,2) NOT NULL DEFAULT 0,
                usuario_id INT NULL,
                usuario_nombre VARCHAR(100) NULL,
                fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                KEY idx_cortes_cliente (cliente_id, fecha),
                CONSTRAINT fk_cortes_cliente FOREIGN KEY (cliente_id) REFERENCES clientes (id) ON DELETE CASCADE
            )
        `);
        console.log('Migración 011_cortes_servicio completada');
    } catch (error) {
        console.error('Error en migración 011_cortes_servicio:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        await pool.query('DROP TABLE IF EXISTS cortes_servicio');
        if (await existeColumna('config_facturacion', 'dias_gracia_corte')) {
            await pool.query('ALTER TABLE config_facturacion DROP COLUMN dias_gracia_corte');
        }
        if (await existeColumna('clientes', 'fecha_corte')) {
            await pool.query('ALTER TABLE clientes DROP COLUMN fecha_corte');
        }
        if (await existeColumna('clientes', 'servicio')) {
            await pool.query('ALTER TABLE clientes DROP COLUMN servicio');
        }
        console.log('Rollback de 011_cortes_servicio completado');
    } catch (error) {
        console.error('Error en rollback 011_cortes_servicio:', error);
        throw error;
    }
};
