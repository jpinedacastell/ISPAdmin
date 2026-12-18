// Cliente mínimo de la API de RouterOS (puerto 8729 con TLS o 8728 sin TLS).
// Cada palabra va con su largo delante y cada frase termina con una palabra vacía.
const net = require('net');
const tls = require('tls');

class ErrorMikrotik extends Error {}

/** Largo de una palabra según el protocolo de RouterOS. */
function codificarLargo(n) {
    if (n < 0x80) return Buffer.from([n]);
    if (n < 0x4000) return Buffer.from([(n >> 8) | 0x80, n & 0xff]);
    if (n < 0x200000) return Buffer.from([(n >> 16) | 0xc0, (n >> 8) & 0xff, n & 0xff]);
    if (n < 0x10000000) return Buffer.from([(n >> 24) | 0xe0, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
    return Buffer.from([0xf0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}

/** Lee un largo desde `buffer` en `pos`. Devuelve [largo, bytesUsados] o null si falta. */
function leerLargo(buffer, pos) {
    if (pos >= buffer.length) return null;
    const b = buffer[pos];
    let bytes;
    let valor;
    if ((b & 0x80) === 0) { bytes = 1; valor = b; }
    else if ((b & 0xc0) === 0x80) { bytes = 2; valor = b & 0x3f; }
    else if ((b & 0xe0) === 0xc0) { bytes = 3; valor = b & 0x1f; }
    else if ((b & 0xf0) === 0xe0) { bytes = 4; valor = b & 0x0f; }
    else { bytes = 5; valor = 0; }
    if (pos + bytes > buffer.length) return null;
    for (let i = 1; i < bytes; i++) valor = valor * 256 + buffer[pos + i];
    return [valor, bytes];
}

function codificarFrase(palabras) {
    const partes = [];
    for (const palabra of palabras) {
        const datos = Buffer.from(palabra, 'utf8');
        partes.push(codificarLargo(datos.length), datos);
    }
    partes.push(Buffer.from([0]));
    return Buffer.concat(partes);
}

/**
 * Saca las frases completas del buffer.
 * @returns {{ frases: string[][], resto: Buffer }}
 */
function leerFrases(buffer) {
    const frases = [];
    let pos = 0;
    let actual = [];
    let inicioFrase = 0;
    for (;;) {
        const largo = leerLargo(buffer, pos);
        if (!largo) break;
        const [n, bytes] = largo;
        if (pos + bytes + n > buffer.length) break;
        pos += bytes;
        if (n === 0) {
            frases.push(actual);
            actual = [];
            inicioFrase = pos;
            continue;
        }
        actual.push(buffer.subarray(pos, pos + n).toString('utf8'));
        pos += n;
    }
    return { frases, resto: buffer.subarray(inicioFrase) };
}

/** "=name=Ana" -> ['name', 'Ana'] */
function atributos(frase) {
    const fila = {};
    for (const palabra of frase.slice(1)) {
        const m = palabra.match(/^=([^=]+)=(.*)$/s);
        if (m) fila[m[1]] = m[2];
    }
    return fila;
}

/**
 * Abre una sesión, entra y ejecuta los comandos uno detrás de otro.
 * Cada comando es un arreglo: ['/queue/simple/print', '=.proplist=name,target'].
 * Devuelve las filas de cada comando.
 * @param {{ host: string, puerto: number, usuario: string, clave: string, tls?: boolean, huella?: string, espera?: number }} acceso
 * @param {string[][]} comandos
 * @returns {Promise<Record<string, string>[][]>}
 */
function ejecutarEnMikrotik(acceso, comandos) {
    return new Promise((resolve, reject) => {
        const usarTls = acceso.tls !== false;
        const opciones = { host: acceso.host, port: acceso.puerto };
        // El router usa un certificado propio, no uno de una entidad pública
        const socket = usarTls ? tls.connect({ ...opciones, rejectUnauthorized: false }) : net.connect(opciones);
        const pendientes = [['/login', `=name=${acceso.usuario}`, `=password=${acceso.clave}`], ...comandos];
        const resultados = [];
        let filas = [];
        let buffer = Buffer.alloc(0);
        let indice = -1;
        let terminado = false;
        let error = null;

        const terminar = (problema) => {
            if (terminado) return;
            terminado = true;
            socket.destroy();
            if (problema) reject(problema);
            else resolve(resultados.slice(1));
        };
        const siguiente = () => {
            indice += 1;
            filas = [];
            error = null;
            if (indice >= pendientes.length) return terminar();
            socket.write(codificarFrase(pendientes[indice]));
        };

        socket.setTimeout(acceso.espera || 15000, () => terminar(new ErrorMikrotik('El MikroTik no respondió a tiempo')));
        socket.on(usarTls ? 'secureConnect' : 'connect', () => {
            // El certificado es propio del router: se compara su huella con la guardada en el .env
            if (usarTls && acceso.huella) {
                const huella = String(socket.getPeerCertificate()?.fingerprint256 || '').replace(/:/g, '').toUpperCase();
                if (huella !== acceso.huella.replace(/:/g, '').toUpperCase()) {
                    return terminar(new ErrorMikrotik('El certificado del MikroTik no es el esperado'));
                }
            }
            siguiente();
        });
        socket.on('error', (e) => terminar(new ErrorMikrotik(`No se pudo conectar con el MikroTik: ${e.message}`)));
        socket.on('close', () => terminar(new ErrorMikrotik('El MikroTik cerró la conexión')));
        socket.on('data', (datos) => {
            buffer = Buffer.concat([buffer, datos]);
            const { frases, resto } = leerFrases(buffer);
            buffer = resto;
            for (const frase of frases) {
                const tipo = frase[0];
                if (tipo === '!re') filas.push(atributos(frase));
                else if (tipo === '!trap') error = atributos(frase).message || 'Error del MikroTik';
                else if (tipo === '!fatal') return terminar(new ErrorMikrotik(frase[1] || 'Error del MikroTik'));
                else if (tipo === '!done') {
                    if (error) {
                        const mensaje = indice === 0 ? 'Usuario o clave del MikroTik incorrectos' : error;
                        return terminar(new ErrorMikrotik(mensaje));
                    }
                    resultados.push(filas);
                    siguiente();
                }
            }
        });
    });
}

module.exports = { ejecutarEnMikrotik, codificarFrase, leerFrases, codificarLargo, leerLargo, atributos, ErrorMikrotik };
