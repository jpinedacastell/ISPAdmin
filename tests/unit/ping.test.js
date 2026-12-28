const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { milisegundos, resumenPing, comandoPing, PAQUETES } = require('../../src/domain/mikrotik/ping');
const { MikrotikService, ErrorMikrotikServicio } = require('../../src/services/mikrotik/MikrotikService');

describe('ping: lectura de RouterOS', () => {
    it('convierte los tiempos de RouterOS a milisegundos', () => {
        assert.equal(milisegundos('1ms394us'), 1.39);
        assert.equal(milisegundos('394us'), 0.39);
        assert.equal(milisegundos('12ms'), 12);
        assert.equal(milisegundos('1s2ms'), 1002);
        assert.equal(milisegundos(''), null);
        assert.equal(milisegundos(undefined), null);
    });

    it('arma el comando con la IP y la cantidad de paquetes', () => {
        assert.deepEqual(comandoPing('172.100.1.25'), ['/ping', '=address=172.100.1.25', `=count=${PAQUETES}`, '=interval=0.5']);
    });

    it('resume un ping con un paquete perdido', () => {
        const r = resumenPing([
            { seq: '0', host: '172.100.1.25', size: '56', ttl: '64', time: '2ms100us', sent: '1', received: '1', 'packet-loss': '0' },
            { seq: '1', host: '172.100.1.25', status: 'timeout', sent: '2', received: '1', 'packet-loss': '50' },
            { seq: '2', host: '172.100.1.25', size: '56', ttl: '64', time: '3ms900us', sent: '3', received: '2', 'packet-loss': '33' },
            { seq: '3', host: '172.100.1.25', size: '56', ttl: '64', time: '3ms', sent: '4', received: '3', 'packet-loss': '25', 'min-rtt': '2ms100us', 'avg-rtt': '3ms', 'max-rtt': '3ms900us' }
        ]);
        assert.equal(r.enviados, 4);
        assert.equal(r.recibidos, 3);
        assert.equal(r.perdida, 25);
        assert.deepEqual([r.minimo, r.promedio, r.maximo], [2.1, 3, 3.9]);
        assert.deepEqual(r.paquetes[1], { numero: 2, ms: null, ttl: null, estado: 'timeout' });
        assert.deepEqual(r.paquetes[0], { numero: 1, ms: 2.1, ttl: 64, estado: 'ok' });
    });

    it('sin respuesta, la pérdida es total', () => {
        const r = resumenPing([
            { seq: '0', status: 'timeout', sent: '1', received: '0' },
            { seq: '1', status: 'timeout', sent: '2', received: '0' }
        ]);
        assert.equal(r.recibidos, 0);
        assert.equal(r.perdida, 100);
        assert.equal(r.promedio, null);
        assert.equal(r.minimo, null);
        assert.equal(resumenPing([]).perdida, 100);
    });

    it('calcula los tiempos si RouterOS no manda los totales', () => {
        const r = resumenPing([{ seq: '0', time: '2ms' }, { seq: '1', time: '4ms' }]);
        assert.deepEqual([r.enviados, r.recibidos, r.minimo, r.promedio, r.maximo], [2, 2, 2, 3, 4]);
    });
});

function crearServicio({ demo = false, cliente = { id: 7, ip: '172.100.1.25', ip_onu: null }, respuesta, falla } = {}) {
    const pedidos = [];
    const mikrotik = {
        configurado: () => true,
        ping: async (ip) => {
            pedidos.push(ip);
            if (falla) throw new Error(falla);
            return respuesta || [{ seq: '0', time: '1ms', sent: '1', received: '1', 'avg-rtt': '1ms', 'min-rtt': '1ms', 'max-rtt': '1ms' }];
        }
    };
    const repo = { ipParaPing: async () => cliente };
    const servicio = new MikrotikService({ mikrotikRepository: repo, mikrotik, enModoDemo: () => demo });
    return { servicio, pedidos };
}

describe('servicio: ping al cliente', () => {
    it('hace ping a la IP del cliente', async () => {
        const { servicio, pedidos } = crearServicio();
        const r = await servicio.ping(7);
        assert.equal(r.ip, '172.100.1.25');
        assert.equal(r.recibidos, 1);
        assert.deepEqual(pedidos, ['172.100.1.25']);
    });

    it('usa la IP de la ONU si el cliente no tiene una guardada', async () => {
        const { servicio, pedidos } = crearServicio({ cliente: { id: 7, ip: null, ip_onu: '172.100.1.30' } });
        await servicio.ping(7);
        assert.deepEqual(pedidos, ['172.100.1.30']);
    });

    it('no hace ping sin IP, con una IP de otra red o en la cuenta demo', async () => {
        await assert.rejects(crearServicio({ cliente: null }).servicio.ping(7), (e) => e.estado === 404);
        await assert.rejects(crearServicio({ cliente: { id: 7, ip: null, ip_onu: null } }).servicio.ping(7), (e) => e.estado === 400);
        const otraRed = crearServicio({ cliente: { id: 7, ip: '8.8.8.8', ip_onu: null } });
        await assert.rejects(otraRed.servicio.ping(7), (e) => e.estado === 400);
        assert.deepEqual(otraRed.pedidos, []);
        await assert.rejects(crearServicio({ demo: true }).servicio.ping(7), (e) => e instanceof ErrorMikrotikServicio && e.estado === 403);
    });

    it('avisa claro si al usuario del MikroTik le falta el permiso', async () => {
        const { servicio } = crearServicio({ falla: 'not enough permissions (9)' });
        await assert.rejects(servicio.ping(7), (e) => e.estado === 403 && /test/.test(e.message));
        await assert.rejects(crearServicio({ falla: 'otra cosa' }).servicio.ping(7), (e) => !(e instanceof ErrorMikrotikServicio));
    });

    it('no manda dos pings a la vez al mismo cliente', async () => {
        const { servicio } = crearServicio();
        const [a, b] = await Promise.allSettled([servicio.ping(7), servicio.ping(7)]);
        assert.equal(a.status, 'fulfilled');
        assert.equal(b.status, 'rejected');
        assert.equal(b.reason.estado, 429);
        assert.equal((await servicio.ping(7)).recibidos, 1, 'al terminar se puede volver a hacer');
    });
});
