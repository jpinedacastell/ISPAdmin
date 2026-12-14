const mysql = require('mysql2/promise');
const { enModoDemo } = require('./contextoDemo');
require('dotenv').config();

const OPCIONES = {
    host: process.env.DB_HOST || 'localhost',
    waitForConnections: true,
    queueLimit: 0
};

const poolReal = mysql.createPool({
    ...OPCIONES,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'c_isp',
    connectionLimit: 10,
    multipleStatements: true // Permitir múltiples consultas
});

// Base con datos ficticios para el usuario demo. Es opcional.
const poolDemo = process.env.DEMO_DB_NAME
    ? mysql.createPool({
        ...OPCIONES,
        user: process.env.DEMO_DB_USER,
        password: process.env.DEMO_DB_PASSWORD,
        database: process.env.DEMO_DB_NAME,
        connectionLimit: 3
    })
    : null;

// Si la base demo no está configurada se lanza un error; nunca se usa la real en su lugar
function poolActual() {
    if (!enModoDemo()) return poolReal;
    if (!poolDemo) throw new Error('La base de datos demo no está configurada');
    return poolDemo;
}

// Función para probar la conexión
async function testConnection() {
    try {
        const connection = await poolReal.getConnection();
        console.log('✅ Conexión a la base de datos establecida correctamente');
        connection.release();
    } catch (error) {
        console.error('Error al conectar a la base de datos:', error.code, error.sqlState);
        throw error;
    }
}

module.exports = {
    query: async (...args) => poolActual().query(...args),
    execute: async (...args) => poolActual().execute(...args),
    getConnection: async () => poolActual().getConnection(),
    end: async () => {
        await poolReal.end();
        if (poolDemo) await poolDemo.end();
    },
    testConnection
};
