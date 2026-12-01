// Ejecutar: node practica-7/demo.js
// Compara la versión anterior y la nueva con los mismos datos.

const { BaseDatosEnMemoria } = require('./compartido/baseDatosEnMemoria');
const { WhatsAppFalso } = require('./compartido/whatsAppFalso');
const antes = require('./antes/registrarPago');
const despues = require('./despues/registrarPago');
const { crearCache } = require('./despues/cacheConTTL');
const { crearSuscriptores } = require('./despues/worker');
const { procesarPendientes } = require('./despues/colaEventos');

const usuario = { id: 1 };
const datos = () => ({
    clientes: [1, 2, 3, 4, 5].map((id) => ({ id, telefono: `+504 9${id}00-000${id}` })),
    facturas: [
        ...[1, 2, 3, 4, 5].map((id) => ({ id, cliente_id: id, monto: 500, estado: 'pendiente', fecha_vencimiento: '2026-12-21' })),
        // Historial del cliente 3: dos meses pagados tarde
        { id: 31, cliente_id: 3, monto: 500, estado: 'pagada', fecha_vencimiento: '2026-09-21', fecha_pago: '2026-10-15' },
        { id: 32, cliente_id: 3, monto: 500, estado: 'pagada', fecha_vencimiento: '2026-10-21', fecha_pago: '2026-11-20' }
    ]
});

function preparar(whatsapp) {
    const db = new BaseDatosEnMemoria({ tablas: datos() });
    const cacheConfig = crearCache({ ttlMs: 60000, cargar: () => db.leerConfiguracion() });
    const contador = { resumen: 0 };
    const cacheResumen = crearCache({ ttlMs: 60000, cargar: () => { contador.resumen++; return db.calcularResumen(); } });
    const suscriptores = crearSuscriptores({ db, whatsapp, cacheConfig, cacheResumen });
    return { db, cacheResumen, suscriptores, contador };
}

async function medir(fn) {
    const inicio = performance.now();
    try { await fn(); return { ms: performance.now() - inicio, ok: true }; } catch (e) { return { ms: performance.now() - inicio, ok: false, error: e.message }; }
}

const titulo = (t) => console.log(`\n=== ${t} ===`);

(async () => {
    titulo('1. Tiempo que espera el administrador al registrar 5 pagos');
    {
        const wa = new WhatsAppFalso();
        const { db } = preparar(wa);
        let total = 0;
        for (let id = 1; id <= 5; id++) total += (await medir(() => antes.registrarPago({ db, whatsapp: wa, facturaId: id, monto: 500, usuario }))).ms;
        console.log(`ANTES:   ${(total / 5).toFixed(0)} ms por pago`);
    }
    {
        const wa = new WhatsAppFalso();
        const { db, suscriptores } = preparar(wa);
        let total = 0;
        for (let id = 1; id <= 5; id++) total += (await medir(() => despues.registrarPago({ db, facturaId: id, monto: 500, usuario }))).ms;
        console.log(`DESPUÉS: ${(total / 5).toFixed(0)} ms por pago  (recibos enviados en ese momento: ${wa.enviados.length})`);
        await procesarPendientes(db, suscriptores);
        console.log(`         el worker los procesa después → recibos enviados: ${wa.enviados.length}`);
    }

    titulo('2. WhatsApp se cae mientras se registra un pago');
    {
        const wa = new WhatsAppFalso({ latencia: 50, disponible: false });
        const { db } = preparar(wa);
        const r = await medir(() => antes.registrarPago({ db, whatsapp: wa, facturaId: 1, monto: 500, usuario }));
        console.log(`ANTES:   respuesta ${r.ok ? 'ok' : 'ERROR: ' + r.error} · factura queda "${db.tablas.facturas[0].estado}" · movimientos: ${db.tablas.movimientos.length}`);
    }
    {
        const wa = new WhatsAppFalso({ latencia: 50, disponible: false });
        const { db, suscriptores } = preparar(wa);
        const r = await medir(() => despues.registrarPago({ db, facturaId: 1, monto: 500, usuario }));
        await procesarPendientes(db, suscriptores);
        const evento = db.tablas.eventos[0];
        console.log(`DESPUÉS: respuesta ${r.ok ? 'ok' : 'ERROR'} · factura queda "${db.tablas.facturas[0].estado}" · movimientos: ${db.tablas.movimientos.length}`);
        console.log(`         evento "${evento.estado}", intentos: ${evento.intentos}, error: ${evento.ultimo_error}`);
        wa.disponible = true;
        await procesarPendientes(db, suscriptores);
        console.log(`         WhatsApp vuelve → evento "${evento.estado}", recibos enviados: ${wa.enviados.length}`);
    }

    titulo('3. El dashboard se abre 20 veces y entra 1 pago');
    {
        const db = new BaseDatosEnMemoria({ tablas: datos() });
        const inicio = db.consultas;
        for (let i = 0; i < 20; i++) await db.calcularResumen();
        console.log(`SIN CACHÉ: ${db.consultas - inicio} consultas pesadas`);
    }
    {
        const wa = new WhatsAppFalso({ latencia: 1 });
        const { db, cacheResumen, suscriptores, contador } = preparar(wa);
        for (let i = 0; i < 10; i++) await cacheResumen.obtener();
        await despues.registrarPago({ db, facturaId: 1, monto: 500, usuario });
        await procesarPendientes(db, suscriptores); // el suscriptor invalida la caché
        for (let i = 0; i < 10; i++) await cacheResumen.obtener();
        const resumen = await cacheResumen.obtener();
        console.log(`CON CACHÉ: ${contador.resumen} consultas pesadas · el dashboard ya muestra el pago: L ${resumen.ingresos}`);
    }

    titulo('4. Riesgo de morosidad calculado por el suscriptor nuevo');
    {
        const wa = new WhatsAppFalso({ latencia: 1 });
        const { db, suscriptores } = preparar(wa);
        await despues.registrarPago({ db, facturaId: 3, monto: 500, usuario }); // paga a tiempo
        await procesarPendientes(db, suscriptores);
        console.log(db.tablas.riesgo_clientes);
    }
})();
