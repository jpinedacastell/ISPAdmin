// Deja la base demo como al inicio: copia la estructura de las tablas de la base
// principal (nunca sus datos) y carga los datos ficticios.
// Uso: npm run demo:reiniciar
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
require('dotenv').config();
const { generarDatosDemo } = require('./datosDemo');

const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
const { DEMO_DB_NAME, DEMO_DB_USER, DEMO_DB_PASSWORD, DEMO_USUARIO, DEMO_PASSWORD } = process.env;

// Las sesiones se guardan siempre en la base principal
const TABLAS_OMITIDAS = ['sessions'];
const ADMIN = { id: 1, nombre: 'Usuario Demo' };

function validarEntorno() {
    const faltantes = Object.entries({ DEMO_DB_NAME, DEMO_DB_USER, DEMO_DB_PASSWORD, DEMO_USUARIO, DEMO_PASSWORD })
        .filter(([, valor]) => !valor)
        .map(([nombre]) => nombre);
    if (faltantes.length) throw new Error(`Faltan variables en el .env: ${faltantes.join(', ')}`);
    if (DEMO_DB_NAME === DB_NAME || DEMO_DB_USER === DB_USER) {
        throw new Error('La base y el usuario demo deben ser distintos a los de la base principal');
    }
}

const conectar = (user, password, database) =>
    mysql.createConnection({ host: DB_HOST || 'localhost', port: Number(DB_PORT || 3306), user, password, database });

async function leerEstructura() {
    const principal = await conectar(DB_USER, DB_PASSWORD, DB_NAME);
    try {
        const [filas] = await principal.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
        const nombres = filas.map((f) => Object.values(f)[0]).filter((n) => !TABLAS_OMITIDAS.includes(n));
        const tablas = [];
        for (const nombre of nombres) {
            const [[fila]] = await principal.query('SHOW CREATE TABLE ??', [nombre]);
            tablas.push({ nombre, sql: fila['Create Table'].replace(/ AUTO_INCREMENT=\d+/, '') });
        }
        return tablas;
    } finally {
        await principal.end();
    }
}

async function crearTablas(demo, tablas) {
    await demo.query('SET FOREIGN_KEY_CHECKS = 0');
    const [actuales] = await demo.query('SHOW TABLES');
    for (const fila of actuales) await demo.query('DROP TABLE ??', [Object.values(fila)[0]]);
    for (const { sql } of tablas) await demo.query(sql);
    await demo.query('SET FOREIGN_KEY_CHECKS = 1');
}

async function cargarDatos(demo) {
    const datos = generarDatosDemo();
    const insertar = (tabla, columnas, filas) => demo.query('INSERT INTO ?? (??) VALUES ?', [tabla, columnas, filas]);

    await insertar('administradores', ['id', 'usuario', 'password', 'nombre', 'email'],
        [[ADMIN.id, DEMO_USUARIO, await bcrypt.hash(DEMO_PASSWORD, 10), ADMIN.nombre, 'demo@ejemplo.com']]);
    await insertar('config_sistema', ['id', 'nombre_sistema', 'logo_url', 'empresa_nombre', 'empresa_telefono', 'empresa_direccion', 'empresa_email'],
        [[1, 'ISP Admin', '/icons/icon.svg', 'Proveedor Demo', '0000-0000', 'Dirección de ejemplo', 'empresa@ejemplo.com']]);
    await insertar('config_facturacion', ['id', 'dia_generacion', 'dias_vencimiento', 'prefijo_factura', 'ultimo_numero'],
        [[1, 1, 15, 'DEMO-', datos.facturas.length]]);

    await insertar('planes', ['id', 'nombre', 'velocidad_descarga', 'velocidad_subida', 'precio'],
        datos.planes.map((p) => [p.id, p.nombre, p.mbps, p.mbps, p.precio]));
    await insertar('clientes', ['id', 'dni', 'nombre', 'apellido', 'email', 'telefono', 'direccion', 'estado', 'created_at'],
        datos.clientes.map((c) => [c.id, c.dni, c.nombre, c.apellido, c.email, c.telefono, c.direccion, c.activo ? 'activo' : 'inactivo', `${c.alta} 12:00:00`]));
    await insertar('cliente_plan', ['cliente_id', 'plan_id', 'fecha_inicio', 'activo', 'created_at'],
        datos.clientes.map((c) => [c.id, c.plan, c.alta, c.activo, `${c.alta} 12:00:00`]));

    await insertar('facturas', ['id', 'cliente_id', 'plan_id', 'numero_factura', 'fecha_emision', 'fecha_vencimiento', 'mes_facturado', 'monto', 'estado', 'fecha_pago', 'metodo_pago', 'monto_pagado', 'pago_recibido'],
        datos.facturas.map((f) => {
            const pagado = f.pago ? f.monto : 0;
            return [f.id, f.cliente, f.plan, f.numero, f.emision, f.vencimiento, f.mes, f.monto, f.pago ? 'pagada' : 'pendiente', f.pago, f.pago ? 'efectivo' : null, pagado, pagado];
        }));
    const ingresos = datos.facturas.filter((f) => f.pago)
        .map((f) => ['ingreso', f.monto, `Pago de factura #${f.id}`, `${f.pago} 12:00:00`, f.cliente, f.id, null, ADMIN.id, ADMIN.nombre]);
    const egresos = datos.gastos
        .map((g) => ['egreso', g.monto, g.descripcion, `${g.fecha} 12:00:00`, null, null, g.categoria, ADMIN.id, ADMIN.nombre]);
    await insertar('movimientos_financieros', ['tipo', 'monto', 'descripcion', 'fecha', 'cliente_id', 'factura_id', 'categoria', 'usuario_id', 'usuario_nombre'],
        [...ingresos, ...egresos]);

    await insertar('servicios_catalogo', ['id', 'nombre', 'precio'], [[1, 'Router nuevo', 900], [2, 'Visita técnica', 200], [3, 'Metro de cable', 15]]);
    await insertar('tickets', ['id', 'cliente_id', 'usuario_apertura_id', 'asunto', 'descripcion', 'estado', 'prioridad', 'created_at'],
        datos.tickets.map((t) => [t.id, t.cliente, ADMIN.id, t.asunto, t.descripcion, t.estado, t.prioridad, `${t.fecha} 12:00:00`]));
    await insertar('ticket_comentarios', ['ticket_id', 'usuario_id', 'comentario'], [[1, ADMIN.id, 'Se revisó la señal, falta medir la velocidad en la noche.']]);
    await insertar('ticket_costos', ['ticket_id', 'descripcion', 'monto'], [[3, 'Transporte', 150]]);

    return datos;
}

async function main() {
    validarEntorno();
    const tablas = await leerEstructura();
    const demo = await conectar(DEMO_DB_USER, DEMO_DB_PASSWORD, DEMO_DB_NAME);
    try {
        await crearTablas(demo, tablas);
        const datos = await cargarDatos(demo);
        console.log(`Base demo lista: ${tablas.length} tablas, ${datos.clientes.length} clientes y ${datos.facturas.length} facturas.`);
    } finally {
        await demo.end();
    }
}

main().catch((error) => {
    console.error('No se pudo reiniciar la base demo:', error.message);
    process.exit(1);
});
