// Conexión SSH a la consola de la OLT VSOL.
// Entra, pasa a modo enable y manda comandos uno por uno esperando el prompt.
const { Client } = require('ssh2');

// Comandos de solo lectura que siempre se pueden mandar
const LECTURA = /^(enable|exit|end|terminal length 0|configure terminal|interface gpon 0\/[1-8]|show [a-z0-9 /:-]+)$/;
// Comandos que cambian la OLT; solo con escritura habilitada
const ESCRITURA = /^(onu add \d{1,3} profile [\w.-]+ sn [A-Za-z0-9]{12}|onu \d{1,3} [\w .:/-]+|write)$/;

const PROMPT = /gpon-olt[^\n]*[>#]\s*$/;

class ErrorOlt extends Error {}

/** Revisa que todos los comandos estén permitidos antes de conectarse. */
function revisarComandos(comandos, escribir) {
    for (const comando of comandos) {
        if (LECTURA.test(comando)) continue;
        if (escribir && ESCRITURA.test(comando)) continue;
        throw new ErrorOlt(`Comando no permitido: ${comando.split(' ').slice(0, 3).join(' ')}`);
    }
}

/**
 * Manda los comandos y devuelve la salida de cada uno.
 * @param {{ host: string, puerto: number, usuario: string, clave: string }} acceso
 * @param {string[]} comandos
 * @param {{ escribir?: boolean, espera?: number }} [opciones]
 * @returns {Promise<string[]>}
 */
function ejecutarEnOlt(acceso, comandos, { escribir = false, espera = 20000 } = {}) {
    revisarComandos(comandos, escribir);
    const pendientes = ['enable', 'terminal length 0', ...comandos, 'end', 'exit'];
    const salidas = [];

    return new Promise((resolve, reject) => {
        const conexion = new Client();
        let buffer = '';
        let actual = -1; // -1 = esperando el primer prompt
        let terminado = false;
        let reloj = null;

        const terminar = (error) => {
            if (terminado) return;
            terminado = true;
            clearTimeout(reloj);
            conexion.end();
            if (error) reject(error);
            else resolve(salidas.slice(2, 2 + comandos.length));
        };
        const vigilar = () => {
            clearTimeout(reloj);
            reloj = setTimeout(() => terminar(new ErrorOlt('La OLT no respondió a tiempo')), espera);
        };

        conexion.on('ready', () => {
            conexion.shell({ term: 'vt100', cols: 220, rows: 1000 }, (error, canal) => {
                if (error) return terminar(error);
                vigilar();
                const mandarSiguiente = () => {
                    actual += 1;
                    buffer = '';
                    if (actual >= pendientes.length) return terminar();
                    vigilar();
                    canal.write(pendientes[actual] + '\n');
                };
                canal.on('data', (datos) => {
                    const texto = datos.toString().replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
                    buffer += texto;
                    if (/(User ?name|Login):\s*$/i.test(buffer)) { buffer = ''; canal.write(acceso.usuario + '\n'); return; }
                    if (/Password:\s*$/i.test(buffer)) { buffer = ''; canal.write(acceso.clave + '\n'); return; }
                    if (/--More--|Press any key/i.test(texto)) { canal.write(' '); return; }
                    if (PROMPT.test(buffer)) {
                        if (actual >= 0) salidas[actual] = limpiarSalida(buffer, pendientes[actual]);
                        // Después de "end" y "exit" la sesión se cierra sola
                        if (actual >= pendientes.length - 2) return terminar();
                        mandarSiguiente();
                    }
                });
                canal.on('close', () => terminar());
            });
        });
        conexion.on('error', (error) => terminar(new ErrorOlt(`No se pudo conectar con la OLT: ${error.message}`)));
        conexion.on('close', () => terminar());
        conexion.connect({
            host: acceso.host,
            port: acceso.puerto,
            username: acceso.usuario,
            password: acceso.clave,
            readyTimeout: 15000,
            algorithms: { serverHostKey: ['ssh-rsa', 'ecdsa-sha2-nistp256', 'ssh-ed25519', 'rsa-sha2-256'] }
        });
    });
}

/** Quita el eco del comando y el prompt final. */
function limpiarSalida(texto, comando) {
    const lineas = texto.replace(/\r/g, '').split('\n');
    if (lineas.length && lineas[0].includes(comando)) lineas.shift();
    if (lineas.length && PROMPT.test(lineas[lineas.length - 1])) lineas.pop();
    return lineas.join('\n');
}

module.exports = { ejecutarEnOlt, revisarComandos, limpiarSalida, ErrorOlt, LECTURA, ESCRITURA };
