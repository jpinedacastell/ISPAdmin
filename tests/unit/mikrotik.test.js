const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const api = require('../../src/integraciones/mikrotik/apiRouterOS');
const colas = require('../../src/domain/mikrotik/colas');
const { MikrotikService, ErrorMikrotikServicio } = require('../../src/services/mikrotik/MikrotikService');

describe('protocolo de la API de RouterOS', () => {
    it('codifica y lee el largo de las palabras en todos los tamaños', () => {
        for (const n of [0, 1, 0x7f, 0x80, 0x3fff, 0x4000, 0x1fffff, 0x200000, 0xfffffff, 0x10000000]) {
            const bytes = api.codificarLargo(n);
            assert.deepEqual(api.leerLargo(bytes, 0), [n, bytes.length], `largo ${n}`);
        }
        assert.equal(api.leerLargo(Buffer.from([0x80]), 0), null);
    });

    it('arma frases y las vuelve a leer aunque lleguen cortadas', () => {
        const datos = Buffer.concat([api.codificarFrase(['!re', '=name=Ana Paz', '=target=172.100.1.5/32']), api.codificarFrase(['!done'])]);
        const mitad = api.leerFrases(datos.subarray(0, 10));
        assert.equal(mitad.frases.length, 0);
        const todo = api.leerFrases(datos);
        assert.deepEqual(todo.frases, [['!re', '=name=Ana Paz', '=target=172.100.1.5/32'], ['!done']]);
        assert.equal(todo.resto.length, 0);
        assert.deepEqual(api.atributos(todo.frases[0]), { name: 'Ana Paz', target: '172.100.1.5/32' });
    });
});

describe('conexión con un MikroTik de mentira', () => {
    let servidor;
    let puerto;
    const recibidos = [];

    before(async () => {
        servidor = net.createServer((socket) => {
            let buffer = Buffer.alloc(0);
            socket.on('data', (datos) => {
                buffer = Buffer.concat([buffer, datos]);
                const { frases, resto } = api.leerFrases(buffer);
                buffer = resto;
                for (const frase of frases) {
                    recibidos.push(frase[0]);
                    const responder = (...f) => f.forEach((x) => socket.write(api.codificarFrase(x)));
                    if (frase[0] === '/login') {
                        if (frase.includes('=password=bien')) responder(['!done']);
                        else responder(['!trap', '=message=invalid user name or password (6)'], ['!done']);
                    } else if (frase[0] === '/queue/simple/print') {
                        // Se manda en dos pedazos para probar que se juntan bien
                        const todo = Buffer.concat([
                            api.codificarFrase(['!re', '=.id=*1', '=name=Ana', '=target=172.100.1.5/32', '=max-limit=5M/10M']),
                            api.codificarFrase(['!re', '=.id=*2', '=name=Luis', '=target=172.100.1.6/32']),
                            api.codificarFrase(['!done'])
                        ]);
                        socket.write(todo.subarray(0, 7));
                        setTimeout(() => socket.write(todo.subarray(7)), 20);
                    } else {
                        responder(['!trap', '=message=no such command'], ['!done']);
                    }
                }
            });
        });
        await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
        puerto = servidor.address().port;
    });
    after(() => servidor.close());

    const acceso = (clave) => ({ host: '127.0.0.1', puerto, usuario: 'api', clave, tls: false, espera: 3000 });

    it('entra y lee las colas', async () => {
        const [filas] = await api.ejecutarEnMikrotik(acceso('bien'), [['/queue/simple/print']]);
        assert.deepEqual(filas.map((f) => f.name), ['Ana', 'Luis']);
        assert.equal(filas[0]['max-limit'], '5M/10M');
        assert.deepEqual(recibidos.slice(-2), ['/login', '/queue/simple/print']);
    });

    it('avisa si la clave está mal', async () => {
        await assert.rejects(api.ejecutarEnMikrotik(acceso('mal'), [['/queue/simple/print']]), /Usuario o clave/);
    });

    it('pasa el mensaje de error de un comando', async () => {
        await assert.rejects(api.ejecutarEnMikrotik(acceso('bien'), [['/no/existe']]), /no such command/);
    });

    it('avisa si no se puede conectar', async () => {
        await assert.rejects(api.ejecutarEnMikrotik({ ...acceso('bien'), puerto: 1 }, []), /No se pudo conectar/);
    });
});

describe('colas del MikroTik', () => {
    it('saca la IP del target y la velocidad', () => {
        assert.equal(colas.ipDeTarget('172.100.1.5/32'), '172.100.1.5');
        assert.equal(colas.ipDeTarget('172.100.1.5/32,172.100.1.9/32'), '172.100.1.5');
        assert.equal(colas.ipDeTarget('ether2'), null);
        assert.deepEqual(colas.limitesDeCola('5M/10M'), { subida: '5 Mbps', bajada: '10 Mbps' });
        assert.deepEqual(colas.limitesDeCola('512k/0'), { subida: '512 kbps', bajada: 'sin límite' });
        assert.equal(colas.velocidadLegible('1G'), '1 Gbps');
        // RouterOS 7 manda los bps sin letra
        assert.deepEqual(colas.limitesDeCola('15000000/25000000'), { subida: '15 Mbps', bajada: '25 Mbps' });
        assert.equal(colas.velocidadLegible('1500000'), '1.5 Mbps');
        assert.equal(colas.velocidadLegible('800'), '800 bps');
        assert.equal(colas.velocidadLegible(undefined), 'sin límite');
    });

    it('une colas con clientes por IP y sugiere por nombre', () => {
        const r = colas.compararColas({
            colas: [
                { '.id': '*3', name: 'Luis_Mejia', target: '172.100.1.9/32', 'max-limit': '5M/10M' },
                { '.id': '*1', name: 'Cola Ana', target: '172.100.1.5/32', 'max-limit': '5M/10M', disabled: 'true' },
                { '.id': '*2', name: 'Otra', target: '172.100.1.5/32' },
                { '.id': '*4', name: 'Oficina', target: '192.168.88.10/32' }
            ],
            clientes: [
                { id: 1, nombre: 'Ana', apellido: 'Paz', ip: '172.100.1.5', estado: 'activo' },
                { id: 2, nombre: 'Luis', apellido: 'Mejía', ip: null, estado: 'activo' },
                { id: 3, nombre: 'Rosa', apellido: 'Lara', ip: '172.100.1.77', estado: 'activo' },
                { id: 4, nombre: 'Pedro', apellido: 'Gil', ip: null, estado: 'inactivo' }
            ]
        });
        assert.deepEqual(r.colas.map((c) => c.ip), ['172.100.1.5', '172.100.1.5', '172.100.1.9', '192.168.88.10']);
        assert.deepEqual(r.colas[0].cliente, { id: 1, nombre: 'Ana Paz' });
        assert.equal(r.colas[0].deshabilitada, true);
        assert.equal(r.colas[0].ipRepetida, true);
        assert.equal(r.colas[2].cliente, null);
        assert.equal(r.colas[2].sugerido.id, 2);
        assert.equal(r.colas[3].ipValida, false);
        assert.deepEqual(r.clientesSinCola, [
            { id: 2, nombre: 'Luis Mejía', ip: null },
            { id: 3, nombre: 'Rosa Lara', ip: '172.100.1.77' }
        ]);
        assert.deepEqual(r.resumen, { colas: 4, conCliente: 2, sinCliente: 2, clientesSinCola: 2 });
    });

    it('calcula qué cambiar en la lista de morosos sin tocar lo que no puso ISPAdmin', () => {
        const r = colas.cambiosListaMorosos(['172.100.1.5', '172.100.1.6'], [
            { '.id': '*a', address: '172.100.1.5', comment: 'ISPAdmin: Ana' },
            { '.id': '*b', address: '172.100.1.7', comment: 'ISPAdmin: Luis' },
            { '.id': '*c', address: '172.100.1.8', comment: 'manual' }
        ]);
        assert.deepEqual(r.agregar, ['172.100.1.6']);
        assert.deepEqual(r.quitar.map((e) => e['.id']), ['*b']);
    });
});

function crearServicio({ demo = false, configurado = true, fallaIdentidad = false } = {}) {
    let lecturas = 0;
    const clientes = [
        { id: 1, nombre: 'Ana', apellido: 'Paz', ip: '172.100.1.5', estado: 'activo' },
        { id: 2, nombre: 'Luis', apellido: 'Mejia', ip: null, estado: 'activo' }
    ];
    const mikrotik = {
        configurado: () => configurado,
        leerColas: async () => {
            lecturas++;
            return [{ '.id': '*1', name: 'Ana', target: '172.100.1.5/32' }, { '.id': '*2', name: 'Luis Mejia', target: '172.100.1.6/32' }];
        },
        identidad: async () => {
            if (fallaIdentidad) throw new Error('timeout');
            return { nombre: 'Router', version: '6.49.2' };
        },
        leerLista: async () => [{ address: '172.100.1.5' }]
    };
    const repo = {
        clientes: async () => clientes,
        cliente: async (id) => clientes.find((c) => c.id === id) || null,
        clienteConIp: async (ip, id) => clientes.find((c) => c.ip === ip && c.id !== id) || null,
        guardarIp: async (id, ip) => {
            const c = clientes.find((x) => x.id === id);
            if (!c) return false;
            c.ip = ip;
            return true;
        }
    };
    const servicio = new MikrotikService({ mikrotikRepository: repo, mikrotik, enModoDemo: () => demo });
    return { servicio, clientes, lecturas: () => lecturas };
}

describe('servicio del MikroTik', () => {
    it('la cuenta demo no llega al MikroTik', async () => {
        const { servicio, lecturas } = crearServicio({ demo: true });
        await assert.rejects(servicio.panel(), (e) => e instanceof ErrorMikrotikServicio && e.estado === 403);
        await assert.rejects(servicio.unirCliente(2, '172.100.1.6'), (e) => e.estado === 403);
        await assert.rejects(servicio.quitarIp(1), (e) => e.estado === 403);
        assert.equal(lecturas(), 0);
    });

    it('avisa si falta configurar el MikroTik', async () => {
        await assert.rejects(crearServicio({ configurado: false }).servicio.panel(), (e) => e.estado === 503);
    });

    it('arma el panel y guarda la lectura un minuto', async () => {
        const { servicio, lecturas } = crearServicio();
        const panel = await servicio.panel();
        assert.equal(panel.resumen.conCliente, 1);
        assert.equal(panel.colas[1].sugerido.id, 2);
        assert.equal(panel.morosos, 1);
        assert.equal(panel.router.version, '6.49.2');
        assert.deepEqual(panel.clientesParaUnir.map((c) => c.id), [2]);
        await servicio.panel();
        assert.equal(lecturas(), 1);
        await servicio.panel({ fresco: true });
        assert.equal(lecturas(), 2);
    });

    it('si no se lee la identidad igual muestra las colas', async () => {
        const panel = await crearServicio({ fallaIdentidad: true }).servicio.panel();
        assert.equal(panel.router, null);
        assert.equal(panel.morosos, null);
        assert.equal(panel.colas.length, 2);
    });

    it('guarda la IP de una cola en el cliente', async () => {
        const { servicio, clientes } = crearServicio();
        assert.deepEqual(await servicio.unirCliente(2, ' 172.100.1.6 '), { cliente: 'Luis Mejia', ip: '172.100.1.6', antes: null });
        assert.equal(clientes[1].ip, '172.100.1.6');
        await servicio.quitarIp(2);
        assert.equal(clientes[1].ip, null);
        await assert.rejects(servicio.quitarIp(99), (e) => e.estado === 404);
    });

    it('no guarda IPs inválidas, sin cola o de otro cliente', async () => {
        const { servicio } = crearServicio();
        await assert.rejects(servicio.unirCliente(2, 'abc'), (e) => e.estado === 400);
        await assert.rejects(servicio.unirCliente(2, '172.100.1.99'), (e) => e.estado === 404);
        await assert.rejects(servicio.unirCliente(99, '172.100.1.6'), (e) => e.estado === 404);
        await assert.rejects(servicio.unirCliente(2, '172.100.1.5'), (e) => e.estado === 409 && /Ana Paz/.test(e.message));
    });
});
