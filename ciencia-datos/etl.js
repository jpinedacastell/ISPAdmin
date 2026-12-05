// ETL de morosidad: extrae facturas de ISPAdmin, limpia y genera dataset + estadísticas
// Uso: npm run etl (necesita el .env de ISPAdmin con acceso a la base de datos)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');
const fs = require('fs');

const CORTE = new Date('2026-11-30');
const DIA = 86400000;
const dias = (a, b) => Math.round((new Date(a) - new Date(b)) / DIA);

(async () => {
    const c = await mysql.createConnection({
        host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER,
        password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true
    });
    // Extracción
    const [facturas] = await c.query(`
        SELECT f.id, f.cliente_id, f.plan_id, p.nombre AS plan, p.precio AS precio_plan,
               f.fecha_emision, f.fecha_vencimiento, f.mes_facturado, f.monto, f.estado,
               f.fecha_pago, f.metodo_pago, f.descuento_monto, f.monto_pagado,
               c.created_at AS cliente_creado,
               (SELECT MIN(DATE(m.fecha)) FROM movimientos_financieros m
                 WHERE m.factura_id = f.id AND m.tipo = 'ingreso') AS fecha_movimiento
        FROM facturas f
        JOIN clientes c ON c.id = f.cliente_id
        JOIN planes p ON p.id = f.plan_id
        ORDER BY f.cliente_id, f.mes_facturado`);
    await c.end();

    const log = { extraidas: facturas.length };
    const METODOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

    // Transformación y limpieza
    let recuperadas = 0, montoImputado = 0, metodoNormalizado = 0;
    const clientesTardios = new Set(facturas.filter((f) => f.cliente_creado.slice(0, 10) > f.mes_facturado).map((f) => f.cliente_id));
    const limpias = [];
    let excluidasDescuento = 0, excluidasRetroactivas = 0;
    for (const f of facturas) {
        const r = { ...f, monto: Number(f.monto), precio_plan: Number(f.precio_plan),
            descuento_monto: Number(f.descuento_monto), monto_pagado: Number(f.monto_pagado) };
        if (r.metodo_pago === 'Descuento 100%') { excluidasDescuento++; continue; }
        // Facturas cargadas tiempo después del mes facturado: su vencimiento no refleja el comportamiento del cliente
        if (dias(r.fecha_emision, r.mes_facturado) > 31) { excluidasRetroactivas++; continue; }
        if (r.estado === 'pagada' && !r.fecha_pago && r.fecha_movimiento) { r.fecha_pago = r.fecha_movimiento; recuperadas++; }
        if (r.estado === 'pagada' && r.monto_pagado === 0) { r.monto_pagado = r.monto - r.descuento_monto; montoImputado++; }
        if (r.metodo_pago) {
            const n = METODOS[r.metodo_pago.toLowerCase()] || r.metodo_pago;
            if (n !== r.metodo_pago) metodoNormalizado++;
            r.metodo_pago = n;
        }
        r.pagada = r.estado === 'pagada' ? 1 : 0;
        r.dias_atraso = r.pagada ? dias(r.fecha_pago, r.fecha_vencimiento) : dias(CORTE, r.fecha_vencimiento);
        r.atrasada = r.dias_atraso > 0 ? 1 : 0;
        r.mes = Number(r.mes_facturado.slice(5, 7));
        r.dia_vencimiento = Number(r.fecha_vencimiento.slice(8, 10));
        r.tiene_descuento = r.descuento_monto > 0 ? 1 : 0;
        limpias.push(r);
    }
    // Variables históricas por cliente: solo con facturas anteriores (sin fuga de información)
    const porCliente = {};
    for (const r of limpias) {
        const h = porCliente[r.cliente_id] || (porCliente[r.cliente_id] = []);
        r.antiguedad_meses = h.length ? Math.round(dias(r.mes_facturado, h[0].mes_facturado) / 30) : 0;
        r.facturas_previas = h.length;
        r.atrasos_previos = h.filter((x) => x.atrasada).length;
        r.tasa_atraso_previa = h.length ? +(r.atrasos_previos / h.length).toFixed(2) : null;
        r.prom_dias_atraso_previo = h.length ? +(h.reduce((s, x) => s + x.dias_atraso, 0) / h.length).toFixed(1) : null;
        h.push(r);
    }
    Object.assign(log, { clientesRegistradosDespues: clientesTardios.size, excluidasDescuento, excluidasRetroactivas, recuperadas, montoImputado, metodoNormalizado, final: limpias.length });

    // Estadísticas para el EDA
    const sum = (a) => a.reduce((s, x) => s + x, 0);
    const prom = (a) => (a.length ? sum(a) / a.length : 0);
    const mediana = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const pagadas = limpias.filter((r) => r.pagada);
    const pendientes = limpias.filter((r) => !r.pagada);
    const da = pagadas.map((r) => r.dias_atraso);
    const eda = {
        clientes: new Set(limpias.map((r) => r.cliente_id)).size,
        pagadas: pagadas.length, pendientes: pendientes.length,
        tasa_atraso: prom(limpias.map((r) => r.atrasada)),
        tasa_atraso_pagadas: prom(pagadas.map((r) => r.atrasada)),
        pagadas_a_tiempo: pagadas.filter((r) => !r.atrasada).length,
        pagadas_tarde: pagadas.filter((r) => r.atrasada).length,
        dias_prom_pagadas: prom(da), dias_mediana_pagadas: mediana(da), dias_min: Math.min(...da), dias_max: Math.max(...da),
        deuda_pendiente: sum(pendientes.map((r) => r.monto - r.descuento_monto)),
        dias_prom_pendientes: prom(pendientes.map((r) => r.dias_atraso)),
        ingreso_cobrado: sum(pagadas.map((r) => r.monto_pagado)),
        rangos: [['Antes del vencimiento', (d) => d < 0], ['El mismo día', (d) => d === 0], ['1 a 15 días', (d) => d >= 1 && d <= 15],
            ['16 a 30 días', (d) => d >= 16 && d <= 30], ['31 a 90 días', (d) => d >= 31 && d <= 90], ['Más de 90 días', (d) => d > 90]]
            .map(([n, f]) => [n, pagadas.filter((r) => f(r.dias_atraso)).length, pendientes.filter((r) => f(r.dias_atraso)).length]),
        porPlan: Object.values(limpias.reduce((a, r) => { (a[r.plan] ||= { plan: r.plan, precio: r.precio_plan, n: 0, atr: 0, pend: 0 }); a[r.plan].n++; a[r.plan].atr += r.atrasada; a[r.plan].pend += 1 - r.pagada; return a; }, {})),
        porMes: Object.values(limpias.reduce((a, r) => { const k = r.mes_facturado.slice(0, 7); (a[k] ||= { mes: k, n: 0, atr: 0, pend: 0 }); a[k].n++; a[k].atr += r.atrasada; a[k].pend += 1 - r.pagada; return a; }, {})).sort((x, y) => x.mes.localeCompare(y.mes)),
        porMetodo: Object.entries(pagadas.reduce((a, r) => { const k = r.metodo_pago || 'Sin dato'; (a[k] ||= [0, 0]); a[k][0]++; a[k][1] += r.atrasada; return a; }, {})),
        porCliente: Object.entries(porCliente).map(([id, h]) => ({ id: Number(id), n: h.length, tasa: prom(h.map((x) => x.atrasada)), pend: h.filter((x) => !x.pagada).length, deuda: sum(h.filter((x) => !x.pagada).map((x) => x.monto - x.descuento_monto)) })),
        porDescuento: [0, 1].map((t) => { const g = limpias.filter((r) => r.tiene_descuento === t); return [t, g.length, prom(g.map((r) => r.atrasada))]; }),
        porAntig: [['0 a 3 meses', 0, 3], ['4 a 12 meses', 4, 12], ['Más de 12 meses', 13, 999]].map(([n, a, b]) => { const g = limpias.filter((r) => r.antiguedad_meses >= a && r.antiguedad_meses <= b); return [n, g.length, prom(g.map((r) => r.atrasada))]; }),
        // Relación entre el historial y el atraso de la factura actual
        porHistorial: [['Sin historial', (t) => t === null], ['Tasa previa 0 a 0.33', (t) => t !== null && t <= 0.33], ['Tasa previa 0.34 a 0.66', (t) => t > 0.33 && t <= 0.66], ['Tasa previa mayor a 0.66', (t) => t > 0.66]]
            .map(([n, f]) => { const g = limpias.filter((r) => f(r.tasa_atraso_previa)); return [n, g.length, prom(g.map((r) => r.atrasada))]; })
    };

    const cols = ['id', 'cliente_id', 'plan', 'precio_plan', 'mes_facturado', 'fecha_vencimiento', 'fecha_pago', 'monto', 'descuento_monto', 'monto_pagado', 'metodo_pago', 'pagada', 'dias_atraso', 'atrasada', 'antiguedad_meses', 'mes', 'dia_vencimiento', 'tiene_descuento', 'facturas_previas', 'atrasos_previos', 'tasa_atraso_previa', 'prom_dias_atraso_previo'];
    fs.writeFileSync(path.join(__dirname, 'datos/dataset_morosidad.csv'), [cols.join(','), ...limpias.map((r) => cols.map((k) => r[k] ?? '').join(','))].join('\n'));
    fs.writeFileSync(path.join(__dirname, 'datos/eda.json'), JSON.stringify({ log, eda }, null, 1));
    console.log(JSON.stringify(log, null, 1));
})();
