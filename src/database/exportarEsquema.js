// Exporta el esquema real de la base de datos a docs/db-export.json.
// Lee information_schema: tablas, columnas, llaves primarias, índices y llaves foráneas.
// Uso: npm run db:export
const fs = require('fs');
const path = require('path');
const pool = require('../config/database');

// MariaDB no tiene Row Level Security como Postgres. El acceso a los datos se
// controla en la aplicación: toda ruta que lee o escribe estas tablas pasa por
// verifyToken (src/middleware/auth.js), que exige una sesión de administrador.
const POLITICAS = {
    administradores: ['administradores_login_con_bcrypt', 'administradores_password_nunca_se_envia', 'administradores_perfil_solo_sesion_propia'],
    sessions: ['sessions_solo_express_session_servidor'],
};
const politicaPorDefecto = (tabla) => [`${tabla}_solo_admin_con_sesion`];

async function exportar() {
    const [[{ bd }]] = await pool.query('SELECT DATABASE() AS bd');
    const [tablas] = await pool.query(
        `SELECT TABLE_NAME AS nombre FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`, [bd]);
    const [columnas] = await pool.query(
        `SELECT TABLE_NAME AS tabla, COLUMN_NAME AS nombre, COLUMN_TYPE AS tipo,
                COLUMN_KEY AS llave, IS_NULLABLE AS nulo
         FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [bd]);
    const [indices] = await pool.query(
        `SELECT DISTINCT TABLE_NAME AS tabla, INDEX_NAME AS nombre
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = ? AND INDEX_NAME <> 'PRIMARY' ORDER BY TABLE_NAME, INDEX_NAME`, [bd]);
    const [foraneas] = await pool.query(
        `SELECT TABLE_NAME AS tabla, COLUMN_NAME AS columna,
                REFERENCED_TABLE_NAME AS refTabla, REFERENCED_COLUMN_NAME AS refColumna
         FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME, COLUMN_NAME`, [bd]);

    const salida = [];
    for (const { nombre } of tablas) {
        const [[{ filas }]] = await pool.query(`SELECT COUNT(*) AS filas FROM \`${nombre}\``);
        salida.push({
            nombre,
            filas: Number(filas),
            columnas: columnas.filter((c) => c.tabla === nombre).map((c) => ({
                nombre: c.nombre,
                tipo: c.tipo,
                ...(c.llave === 'PRI' ? { pk: true } : {}),
                nulo: c.nulo === 'YES'
            })),
            indices: indices.filter((i) => i.tabla === nombre).map((i) => i.nombre),
            relaciones: foraneas.filter((f) => f.tabla === nombre)
                .map((f) => ({ columna: f.columna, referencia: `${f.refTabla}.${f.refColumna}` })),
            politicas_rls: POLITICAS[nombre] || politicaPorDefecto(nombre)
        });
    }

    const exportado = {
        generado_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        motor: 'mariadb',
        nota_politicas: 'MariaDB no soporta RLS. Las políticas se aplican en la aplicación con el middleware verifyToken, que exige sesión de administrador en cada ruta que accede a estas tablas.',
        tablas: salida
    };
    const destino = path.join(__dirname, '../../docs/db-export.json');
    fs.writeFileSync(destino, JSON.stringify(exportado, null, 2) + '\n');

    const relaciones = salida.reduce((s, t) => s + t.relaciones.length, 0);
    const mayor = [...salida].sort((a, b) => b.filas - a.filas)[0];
    console.log(`Exportado ${destino}`);
    console.log(`${salida.length} tablas, ${relaciones} llaves foráneas, tabla con más filas: ${mayor.nombre} (${mayor.filas})`);
}

exportar()
    .catch((error) => { console.error('Error al exportar el esquema:', error.message); process.exitCode = 1; })
    .finally(() => pool.end());
