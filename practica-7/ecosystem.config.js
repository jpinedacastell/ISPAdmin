// Propuesta de despliegue con PM2 (hoy producción corre una sola instancia en modo fork).
// La app web se puede copiar en varias instancias porque no guarda estado en memoria:
// las sesiones ya están en MariaDB (express-mysql-session en src/app.js).
// El worker va aparte para que el trabajo lento no le quite tiempo a las peticiones.

module.exports = {
    apps: [
        {
            name: 'ISP-Admin',
            script: 'src/app.js',
            exec_mode: 'cluster',
            instances: 2,
            env: { NODE_ENV: 'production', PORT: 4003 }
        },
        {
            name: 'ISP-Admin-worker',
            script: 'src/worker.js', // al integrar la práctica al sistema
            exec_mode: 'fork',
            instances: 1
        }
    ]
};
