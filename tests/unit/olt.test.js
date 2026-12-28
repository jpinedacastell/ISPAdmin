const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const onus = require('../../src/domain/olt/onus');
const alta = require('../../src/domain/olt/alta');
const { revisarComandos, limpiarSalida } = require('../../src/integraciones/olt/consolaOlt');
const { OltService, ErrorOltServicio } = require('../../src/services/olt/OltService');

// Configuración de ejemplo con los tres modos que usa AdminOLT
const CONFIG = `
interface gpon 0/1
exit
!
interface gpon 0/1
 no onu auto-learn
 onu add 1 profile VSOL-Generic sn HWTC19584d24
 onu 1 desc Ana_Paz
 onu 1 gemport 1 tcont 1 portid 145
 onu 1 gemport 1 traffic-limit downstream ADMINOLT-100-MEGAS-DOWN
 onu 1 service INTERNET gemport 1 vlan 100 iphost 1
 onu 1 iphost 1 static-ip 172.100.1.4 255.255.255.0 172.100.1.1
 onu add 2 profile HG8010H sn HWTC3ee018a1
 onu 2 desc Luis Mejia
 onu 2 gemport 1 tcont 1 portid 146
 onu 2 pri wan_adv index 1 route ipv4 static ip 172.100.1.2 mask 255.255.255.0 gw 172.100.1.1 dns master 8.8.8.8
 onu add 4 profile VSOL-Generic sn OEMT3c5e92d1
 onu 4 gemport 1 tcont 1 portid 148
 onu 4 portvlan eth 1 mode tag vlan 100
 onu add 5 profile VSOL-Generic sn GPON0083a538
 onu 5 gemport 1 tcont 1 portid 149
 onu 5 iphost 1 static-ip 172.100.1.4 255.255.255.0 172.100.1.1
exit
!
interface gpon 0/2
 onu add 1 profile EG8141A5 sn BTPTdd2761ca
 onu 1 desc Sin_Nombre
exit
`;

describe('lectura de la configuración de la OLT', () => {
    const lista = onus.parsearConfiguracion(CONFIG);

    it('saca cada ONU con su puerto, serie, perfil, IP y modo', () => {
        assert.equal(lista.length, 5);
        const [uno, dos, cuatro] = lista;
        assert.deepEqual(
            { pon: uno.pon, onuId: uno.onuId, sn: uno.sn, perfil: uno.perfil, descripcion: uno.descripcion, modo: uno.modo, ip: uno.ip, portid: uno.portid, velocidad: uno.velocidad },
            { pon: '0/1', onuId: 1, sn: 'HWTC19584D24', perfil: 'VSOL-Generic', descripcion: 'Ana_Paz', modo: 'iphost', ip: '172.100.1.4', portid: 145, velocidad: 'ADMINOLT-100-MEGAS-DOWN' }
        );
        assert.equal(dos.modo, 'router');
        assert.equal(dos.ip, '172.100.1.2');
        assert.equal(cuatro.modo, 'puente');
        assert.equal(cuatro.ip, null);
        assert.equal(lista[4].pon, '0/2');
        assert.equal(lista[4].modo, 'manual');
    });

    it('encuentra las IPs repetidas', () => {
        assert.deepEqual(onus.ipsDuplicadas(lista), { '172.100.1.4': ['0/1:1', '0/1:5'] });
    });

    it('da el número de ONU libre más bajo y el siguiente portid', () => {
        assert.equal(onus.siguienteOnuId(lista, '0/1'), 3);
        assert.equal(onus.siguienteOnuId(lista, '0/3'), 1);
        assert.equal(onus.siguientePortId(lista, '0/1'), 150);
        assert.equal(onus.siguientePortId(lista, '0/3'), 145);
        const lleno = Array.from({ length: 128 }, (_, i) => ({ pon: '0/8', onuId: i + 1 }));
        assert.equal(onus.siguienteOnuId(lleno, '0/8'), null);
    });

    it('propone una IP libre sin usar el gateway', () => {
        assert.equal(onus.siguienteIpLibre(['172.100.1.2', '172.100.1.3', null]), '172.100.1.4');
        assert.equal(onus.siguienteIpLibre([]), '172.100.1.2');
        const todas = Array.from({ length: 253 }, (_, i) => `172.100.1.${i + 2}`);
        assert.equal(onus.siguienteIpLibre(todas), null);
    });

    it('acepta solo IPs de la red de clientes', () => {
        assert.equal(onus.ipDeClienteValida('172.100.1.25'), true);
        assert.equal(onus.ipDeClienteValida('172.100.1.1'), false);
        assert.equal(onus.ipDeClienteValida('172.100.1.255'), false);
        assert.equal(onus.ipDeClienteValida('172.100.1.025'), false);
        assert.equal(onus.ipDeClienteValida('192.168.1.5'), false);
    });

    it('saca los números de serie de la búsqueda de ONUs nuevas', () => {
        const texto = 'GPON0/1:1   HWTC1234abcd   EG8145V5\nGPON0/1:2  ZTEGc0ffee12\nOnuIndex 123456789012';
        assert.deepEqual(onus.parsearAutoFind(texto), ['HWTC1234ABCD', 'ZTEGC0FFEE12']);
        assert.deepEqual(onus.parsearAutoFind(''), []);
    });
});

describe('estado y señal', () => {
    it('traduce el código de estado', () => {
        assert.equal(onus.estadoOnu(3), 'en_linea');
        assert.equal(onus.estadoOnu('6'), 'apagada');
        assert.equal(onus.estadoOnu(2), 'otro');
        assert.equal(onus.estadoOnu(undefined), 'desconocido');
    });

    it('clasifica la señal y no toma 0.00 como señal', () => {
        assert.equal(onus.calidadSenal('-21.25'), 'buena');
        assert.equal(onus.calidadSenal(-26), 'regular');
        assert.equal(onus.calidadSenal('-28.4'), 'mala');
        assert.equal(onus.calidadSenal('0.00'), null);
        assert.equal(onus.calidadSenal('N/A'), null);
    });

    it('muestra el tiempo encendida en corto', () => {
        assert.equal(onus.segundosEncendida('15880 s'), 15880);
        assert.equal(onus.segundosEncendida('N/A'), null);
        assert.equal(onus.tiempoLegible(15880), '4 h 24 min');
        assert.equal(onus.tiempoLegible(3 * 86400 + 7200), '3 d 2 h');
        assert.equal(onus.tiempoLegible(600), '10 min');
        assert.equal(onus.tiempoLegible(null), '');
    });
});

describe('sugerencia de cliente por el nombre de la ONU', () => {
    const clientes = [
        { id: 1, nombre: 'Ana María', apellido: 'Paz' },
        { id: 2, nombre: 'Luis', apellido: 'Mejía Soto' },
        { id: 3, nombre: 'José', apellido: 'Mejía' }
    ];

    it('compara sin tildes y con guiones bajos', () => {
        assert.equal(onus.sugerirCliente('Luis_Mejia', clientes).id, 2);
        assert.equal(onus.sugerirCliente('ana maria paz', clientes).id, 1);
    });

    it('no sugiere con una sola palabra en común si hay más', () => {
        assert.equal(onus.sugerirCliente('Mejia_Casa_Nueva', clientes), null);
        assert.equal(onus.sugerirCliente('', clientes), null);
    });
});

describe('lista de ONUs para la pantalla', () => {
    it('junta configuración, señal y clientes vinculados', () => {
        const configuracion = onus.parsearConfiguracion(CONFIG);
        const r = onus.armarListaOnus({
            configuracion,
            snmp: { '0/1:1': { estado: 3, rx: '-28.10', modelo: 'unknown', encendida: '600 s' }, '0/1:2': { estado: 6, rx: '0.00', modelo: 'EG8247W5' } },
            vinculos: [{ sn: 'HWTC19584D24', cliente_id: 1, nombre: 'Ana', apellido: 'Paz' }],
            clientes: [{ id: 1, nombre: 'Ana', apellido: 'Paz' }, { id: 2, nombre: 'Luis', apellido: 'Mejia' }]
        });
        const [uno, dos] = r.onus;
        assert.deepEqual(uno.cliente, { id: 1, nombre: 'Ana Paz' });
        assert.equal(uno.senal, 'mala');
        assert.equal(uno.modelo, null);
        assert.equal(uno.ipRepetida, true);
        assert.equal(uno.encendida, '10 min');
        assert.equal(dos.estado, 'apagada');
        assert.equal(dos.rx, null);
        assert.equal(dos.modelo, 'EG8247W5');
        assert.equal(dos.sugerido.id, 2);
        assert.deepEqual(r.resumen, { total: 5, enLinea: 1, apagadas: 1, senalMala: 1, sinCliente: 4 });
    });
});

describe('alta de ONU', () => {
    const base = { pon: '0/1', sn: 'hwtc1234abcd', clienteId: '7', metodo: 'iphost', perfil: 'VSOL-Generic', velocidad: 'ADMINOLT-100-MEGAS-DOWN', ip: '172.100.1.30' };

    it('valida y limpia los datos del formulario', () => {
        const ok = alta.validarAlta(base);
        assert.equal(ok.sn, 'HWTC1234ABCD');
        assert.equal(ok.clienteId, 7);
        assert.match(alta.validarAlta({ ...base, pon: '0/9' }).error, /PON/);
        assert.match(alta.validarAlta({ ...base, sn: 'abc' }).error, /serie/);
        assert.match(alta.validarAlta({ ...base, clienteId: '' }).error, /cliente/);
        assert.match(alta.validarAlta({ ...base, metodo: 'dhcp' }).error, /IP/);
        assert.match(alta.validarAlta({ ...base, perfil: 'X; write' }).error, /Perfil/);
        assert.match(alta.validarAlta({ ...base, velocidad: '1G' }).error, /Velocidad/);
        assert.match(alta.validarAlta({ ...base, ip: '172.100.1.1' }).error, /IP/);
        assert.match(alta.validarAlta(null).error, /PON/);
    });

    it('arma la descripción sin tildes ni espacios', () => {
        assert.equal(alta.descripcionOnu('José Ángel', 'Núñez'), 'Jose_Angel_Nunez');
        assert.equal(alta.descripcionOnu('', ''), 'Cliente');
        assert.equal(alta.descripcionOnu('A'.repeat(40), 'B').length, 32);
    });

    const datos = { pon: '0/2', onuId: 9, sn: 'HWTC1234ABCD', perfil: 'HG8010H', descripcion: 'Ana_Paz', portid: 153, velocidad: 'ADMINOLT-25-MEGAS-DOWN', ip: '172.100.1.30' };

    it('con iphost la OLT le pone la IP a la ONU', () => {
        const c = alta.comandosDeAlta({ ...datos, metodo: 'iphost' });
        assert.equal(c[0], 'interface gpon 0/2');
        assert.equal(c[1], 'onu add 9 profile HG8010H sn HWTC1234ABCD');
        assert.ok(c.includes('onu 9 gemport 1 tcont 1 portid 153'));
        assert.ok(c.includes('onu 9 service INTERNET gemport 1 vlan 100 iphost 1'));
        assert.ok(c.includes('onu 9 iphost 1 static-ip 172.100.1.30 255.255.255.0 172.100.1.1'));
        assert.equal(c.at(-1), 'exit');
    });

    it('en modo router configura la WAN', () => {
        const c = alta.comandosDeAlta({ ...datos, metodo: 'router' });
        assert.ok(c.includes('onu 9 service INTERNET gemport 1 vlan 100'));
        assert.ok(c.some((x) => x.includes('route ipv4 static ip 172.100.1.30 mask 255.255.255.0 gw 172.100.1.1')));
        assert.ok(!c.some((x) => x.includes('iphost')));
    });

    it('a mano no manda IP y deja los datos para el técnico', () => {
        const c = alta.comandosDeAlta({ ...datos, metodo: 'manual' });
        assert.ok(!c.some((x) => x.includes('172.100.1.30')));
        assert.deepEqual(alta.datosParaTecnico('172.100.1.30'), { ip: '172.100.1.30', mascara: '255.255.255.0', gateway: '172.100.1.1', vlan: 100, dns1: '8.8.8.8', dns2: '8.8.4.4' });
    });

    it('todos los comandos del alta pasan el filtro de escritura y no el de lectura', () => {
        for (const metodo of Object.keys(alta.METODOS)) {
            const c = ['configure terminal', ...alta.comandosDeAlta({ ...datos, metodo }), 'write'];
            assert.doesNotThrow(() => revisarComandos(c, true));
            assert.throws(() => revisarComandos(c, false), /no permitido/);
        }
    });

    it('recuerda el último método usado con cada perfil', () => {
        const historial = [
            { perfil: 'EG8247W5', metodo_ip: 'manual' },
            { perfil: 'EG8247W5', metodo_ip: 'iphost' },
            { perfil: 'HG8010H', metodo_ip: 'router' },
            { perfil: null, metodo_ip: 'iphost' }
        ];
        assert.deepEqual(alta.metodosPorPerfil(historial), { EG8247W5: 'manual', HG8010H: 'router' });
    });
});

describe('consola de la OLT', () => {
    it('solo deja pasar comandos de lectura si no hay escritura', () => {
        assert.doesNotThrow(() => revisarComandos(['show running-config', 'configure terminal', 'interface gpon 0/3', 'show onu auto-find'], false));
        assert.throws(() => revisarComandos(['write'], false), /no permitido/);
        assert.throws(() => revisarComandos(['show running-config; reboot'], false), /no permitido/);
        assert.throws(() => revisarComandos(['reboot'], true), /no permitido/);
        assert.throws(() => revisarComandos(['interface gpon 0/9'], false), /no permitido/);
    });

    it('quita el eco del comando y el prompt', () => {
        assert.equal(limpiarSalida('show onu info\nlinea 1\nlinea 2\ngpon-olt(config-pon-0/1)# ', 'show onu info'), 'linea 1\nlinea 2');
    });
});

// ---------- Servicio con OLT y repositorio de mentira ----------

function crearServicio({ demo = false, escritura = false, configurada = true, config = CONFIG, fallaSnmp = false } = {}) {
    let textoConfig = config;
    const escritos = [];
    const guardado = { vinculos: [], ips: {} };
    const clientes = [
        { id: 1, nombre: 'Ana', apellido: 'Paz', ip: null, estado: 'activo' },
        { id: 2, nombre: 'Luis', apellido: 'Mejia', ip: '172.100.1.40', estado: 'activo' },
        { id: 3, nombre: 'Rosa', apellido: 'Lara', ip: null, estado: 'activo' }
    ];
    const repo = {
        vinculos: async () => guardado.vinculos.map((v) => ({ ...v, ...clientes.find((c) => c.id === v.cliente_id) })),
        clientes: async () => clientes,
        cliente: async (id) => clientes.find((c) => c.id === id) || null,
        onuDeCliente: async (id) => guardado.vinculos.find((v) => v.cliente_id === id) || null,
        ipsDeClientes: async () => clientes.filter((c) => c.ip).map((c) => ({ id: c.id, ip: c.ip })),
        historialMetodos: async () => [{ perfil: 'HG8010H', metodo_ip: 'router' }],
        vincular: async (d) => {
            guardado.vinculos = guardado.vinculos.filter((v) => v.sn !== d.sn && v.cliente_id !== d.clienteId);
            guardado.vinculos.push({ cliente_id: d.clienteId, sn: d.sn, pon: d.pon, onu_id: d.onuId, ip: d.ip, metodo_ip: d.metodoIp, modelo: d.modelo, origen: d.origen });
        },
        desvincular: async (id) => {
            const antes = guardado.vinculos.length;
            guardado.vinculos = guardado.vinculos.filter((v) => v.cliente_id !== id);
            return guardado.vinculos.length < antes;
        },
        guardarIpCliente: async (id, ip) => { guardado.ips[id] = ip; clientes.find((c) => c.id === id).ip = ip; }
    };
    let lecturas = 0;
    const pedidosSnmp = [];
    const olt = {
        configurada: () => configurada,
        escrituraHabilitada: () => escritura,
        leerConsola: async (comandos) => {
            lecturas++;
            return comandos.map((c) => (c === 'show running-config' ? textoConfig : c === 'show onu auto-find' ? 'GPON0/1:1 HWTCAAAA0001\nGPON0/1:2 HWTC19584D24' : ''));
        },
        leerSnmp: async (claves) => {
            if (fallaSnmp) throw new Error('timeout');
            pedidosSnmp.push(claves);
            return { '0/1:1': { estado: 3, sn: 'HWTC19584d24', rx: '-20.5', modelo: 'EG8247W5', encendida: '7200 s' } };
        },
        escribirConsola: async (comandos) => {
            escritos.push(comandos);
            // La OLT "acepta" el alta: se agrega la ONU a la configuración
            const add = comandos.find((c) => c.startsWith('onu add'));
            const pon = comandos.find((c) => c.startsWith('interface gpon')).split(' ')[2];
            textoConfig += `\ninterface gpon ${pon}\n ${add}\nexit\n`;
            return comandos.map(() => '');
        }
    };
    const servicio = new OltService({
        onuRepository: repo, olt, enModoDemo: () => demo,
        enTransaccion: (trabajo) => trabajo({ onus: repo })
    });
    return { servicio, escritos, guardado, lecturas: () => lecturas, pedidosSnmp };
}

describe('servicio de la OLT', () => {
    it('la cuenta demo no llega a la OLT', async () => {
        const { servicio, lecturas } = crearServicio({ demo: true });
        await assert.rejects(servicio.panel(), (e) => e instanceof ErrorOltServicio && e.estado === 403);
        await assert.rejects(servicio.prepararAlta({}), (e) => e.estado === 403);
        await assert.rejects(servicio.desvincular(1), (e) => e.estado === 403);
        assert.equal(lecturas(), 0);
    });

    it('avisa si falta configurar la OLT', async () => {
        const { servicio } = crearServicio({ configurada: false });
        await assert.rejects(servicio.panel(), (e) => e.estado === 503);
    });

    it('arma el panel y guarda la lectura un minuto', async () => {
        const { servicio, lecturas, pedidosSnmp } = crearServicio();
        const panel = await servicio.panel();
        assert.deepEqual(pedidosSnmp[0], ['0/1:1', '0/1:2', '0/1:4', '0/1:5', '0/2:1']);
        assert.equal(panel.resumen.total, 5);
        assert.equal(panel.onus[0].estado, 'en_linea');
        assert.deepEqual(panel.metodosPorPerfil, { HG8010H: 'router' });
        assert.equal(panel.escritura, false);
        await servicio.panel();
        assert.equal(lecturas(), 1);
        await servicio.panel({ fresco: true });
        assert.equal(lecturas(), 2);
    });

    it('dos pedidos a la vez comparten la misma lectura', async () => {
        const { servicio, lecturas } = crearServicio();
        await Promise.all([servicio.panel({ fresco: true }), servicio.panel({ fresco: true }), servicio.onusNuevas('0/1')]);
        // una lectura de la configuración + la búsqueda de ONUs nuevas
        assert.equal(lecturas(), 2);
    });

    it('se refresca sola en segundo plano y se puede detener', async () => {
        const { servicio, lecturas } = crearServicio();
        const detener = servicio.mantenerActualizado(20);
        // Se espera a que haya dos lecturas en vez de un tiempo fijo (en CI puede ir lento)
        const limite = Date.now() + 2000;
        while (lecturas() < 2 && Date.now() < limite) await new Promise((r) => setTimeout(r, 10));
        detener();
        const hechas = lecturas();
        assert.ok(hechas >= 2, `lecturas: ${hechas}`);
        await new Promise((r) => setTimeout(r, 50));
        assert.equal(lecturas(), hechas);
        assert.equal(typeof crearServicio({ configurada: false }).servicio.mantenerActualizado()(), 'undefined');
    });

    it('sin SNMP igual muestra la lista', async () => {
        const { servicio } = crearServicio({ fallaSnmp: true });
        const panel = await servicio.panel();
        assert.equal(panel.onus[0].estado, 'desconocido');
    });

    it('las ONUs nuevas no incluyen las ya registradas', async () => {
        const { servicio } = crearServicio();
        assert.deepEqual(await servicio.onusNuevas('0/1'), ['HWTCAAAA0001']);
        await assert.rejects(servicio.onusNuevas('0/9'), (e) => e.estado === 400);
    });

    it('vincula una ONU y le copia la IP al cliente que no tenía', async () => {
        const { servicio, guardado, pedidosSnmp } = crearServicio();
        const r = await servicio.vincular(1, 'hwtc19584d24', 'admin');
        assert.deepEqual(r, { cliente: 'Ana Paz', ip: '172.100.1.4' });
        assert.equal(guardado.vinculos[0].modelo, 'EG8247W5');
        assert.equal(guardado.ips[1], '172.100.1.4');
        await assert.rejects(servicio.vincular(1, 'NOEXISTE0000'), (e) => e.estado === 404);
        await assert.rejects(servicio.vincular(99, 'HWTC19584D24'), (e) => e.estado === 404);

        const onu = await servicio.onuDelCliente(1);
        assert.deepEqual(pedidosSnmp.at(-1), ['0/1:1']);
        assert.equal(onu.estado, 'en_linea');
        assert.equal(onu.senal, 'buena');
        assert.equal(onu.encendida, '2 h 0 min');
        assert.equal(await servicio.onuDelCliente(3), null);

        // Si en ese lugar ahora hay otra ONU, se avisa que ya no está
        await servicio.vincular(2, 'HWTC3EE018A1', null);
        const otra = await servicio.onuDelCliente(2);
        assert.equal(otra.estado, 'no_esta');
        assert.equal(otra.rx, null);
        servicio.olt.leerSnmp = async () => { throw new Error('timeout'); };
        assert.equal((await servicio.onuDelCliente(1)).estado, 'desconocido');

        await servicio.desvincular(1);
        await assert.rejects(servicio.desvincular(1), (e) => e.estado === 404);
    });

    it('la IP sugerida no choca con ONUs ni clientes', async () => {
        const { servicio } = crearServicio();
        assert.equal(await servicio.ipSugerida(), '172.100.1.3');
    });

    const datosAlta = { pon: '0/1', sn: 'HWTCAAAA0001', clienteId: 3, metodo: 'manual', perfil: 'VSOL-Generic', velocidad: 'ADMINOLT-100-MEGAS-DOWN', ip: '172.100.1.50' };

    it('la vista previa arma los comandos sin escribir', async () => {
        const { servicio, escritos } = crearServicio();
        const r = await servicio.prepararAlta(datosAlta);
        assert.equal(r.alta.onuId, 3);
        assert.equal(r.alta.portid, 150);
        assert.equal(r.alta.descripcion, 'Rosa_Lara');
        assert.equal(r.comandos[1], 'onu add 3 profile VSOL-Generic sn HWTCAAAA0001');
        assert.equal(r.tecnico.ip, '172.100.1.50');
        assert.equal(escritos.length, 0);
    });

    it('no deja repetir serie, IP o cliente', async () => {
        const { servicio } = crearServicio();
        await assert.rejects(servicio.prepararAlta({ ...datosAlta, sn: 'HWTC19584D24' }), /ya está registrada/);
        await assert.rejects(servicio.prepararAlta({ ...datosAlta, ip: '172.100.1.2' }), /ya la tiene la ONU/);
        await assert.rejects(servicio.prepararAlta({ ...datosAlta, ip: '172.100.1.40' }), /otro cliente/);
        await assert.rejects(servicio.prepararAlta({ ...datosAlta, clienteId: 99 }), (e) => e.estado === 404);
        await servicio.vincular(3, 'HWTC19584D24', null);
        await assert.rejects(servicio.prepararAlta(datosAlta), /ya tiene una ONU/);
    });

    it('con la escritura apagada no manda nada a la OLT', async () => {
        const { servicio, escritos } = crearServicio({ escritura: false });
        await assert.rejects(servicio.registrarAlta(datosAlta, 'admin'), (e) => e.estado === 409 && /desactivado/.test(e.message));
        assert.equal(escritos.length, 0);
    });

    it('con la escritura encendida registra, guarda y vincula', async () => {
        const { servicio, escritos, guardado } = crearServicio({ escritura: true });
        const r = await servicio.registrarAlta(datosAlta, 'admin');
        assert.equal(escritos.length, 1);
        assert.equal(escritos[0][0], 'configure terminal');
        assert.equal(escritos[0].at(-1), 'write');
        assert.equal(r.aviso, null);
        assert.deepEqual(guardado.vinculos[0], { cliente_id: 3, sn: 'HWTCAAAA0001', pon: '0/1', onu_id: 3, ip: '172.100.1.50', metodo_ip: 'manual', modelo: null, origen: 'ispadmin' });
        assert.equal(guardado.ips[3], '172.100.1.50');
    });

    it('si la ONU no aparece después de escribir, avisa y no guarda', async () => {
        const { servicio, guardado } = crearServicio({ escritura: true });
        servicio.olt.escribirConsola = async (c) => c.map((x) => (x.startsWith('onu add') ? '% Invalid input detected' : ''));
        await assert.rejects(servicio.registrarAlta(datosAlta, 'admin'), (e) => e.estado === 502 && /Invalid input/.test(e.message));
        assert.equal(guardado.vinculos.length, 0);
    });
});
