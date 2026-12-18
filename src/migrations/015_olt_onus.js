const pool = require('../config/database');

async function existeColumna(tabla, columna) {
    const [columnas] = await pool.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
    `, [tabla, columna]);
    return columnas.length > 0;
}

// IP fija del cliente (la misma de su cola en el MikroTik) y la ONU que tiene en la OLT
exports.up = async () => {
    try {
        if (!(await existeColumna('clientes', 'ip'))) {
            await pool.query('ALTER TABLE clientes ADD COLUMN ip VARCHAR(15) NULL, ADD INDEX idx_clientes_ip (ip)');
        }
        await pool.query(`
            CREATE TABLE IF NOT EXISTS onus (
                id INT AUTO_INCREMENT PRIMARY KEY,
                cliente_id INT NOT NULL,
                pon VARCHAR(5) NOT NULL,
                onu_id INT NOT NULL,
                sn VARCHAR(16) NOT NULL,
                perfil VARCHAR(40) NULL,
                modelo VARCHAR(40) NULL,
                metodo_ip ENUM('iphost','router','manual','puente') NOT NULL DEFAULT 'manual',
                ip VARCHAR(15) NULL,
                origen ENUM('adminolt','ispadmin') NOT NULL DEFAULT 'adminolt',
                usuario_nombre VARCHAR(100) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_onus_cliente (cliente_id),
                UNIQUE KEY uq_onus_sn (sn),
                CONSTRAINT fk_onus_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
            )
        `);
        console.log('Migración 015_olt_onus completada');
    } catch (error) {
        console.error('Error en migración 015_olt_onus:', error);
        throw error;
    }
};

exports.down = async () => {
    try {
        await pool.query('DROP TABLE IF EXISTS onus');
        if (await existeColumna('clientes', 'ip')) await pool.query('ALTER TABLE clientes DROP INDEX idx_clientes_ip, DROP COLUMN ip');
        console.log('Rollback de 015_olt_onus completado');
    } catch (error) {
        console.error('Error en rollback 015_olt_onus:', error);
        throw error;
    }
};
