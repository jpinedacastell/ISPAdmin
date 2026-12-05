// Gráficas del EDA a partir de eda.json (SVG -> PNG)
const fs = require('fs');
const sharp = require('sharp');
const path = require('path');
const { eda } = require('./datos/eda.json');
const metricas = require('./resultados/metricas.json');

const W = 800, H = 420, M = { t: 50, r: 30, b: 70, l: 60 };
const FUENTE = "font-family='Liberation Sans, Arial, sans-serif'";
const AZUL = '#2F5D8A', ROJO = '#C0504D', GRIS = '#8C8C8C', TEXTO = '#222';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const svg = (titulo, cuerpo) => `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'>
<rect width='100%' height='100%' fill='white'/>
<text x='${W / 2}' y='28' text-anchor='middle' ${FUENTE} font-size='17' font-weight='bold' fill='${TEXTO}'>${esc(titulo)}</text>${cuerpo}</svg>`;
const txt = (x, y, s, o = '') => `<text x='${x}' y='${y}' ${FUENTE} ${o.includes('font-size') ? '' : "font-size='12'"} fill='${TEXTO}' ${o}>${esc(s)}</text>`;
const leyenda = (items, x, y) => items.map(([c, n], i) => `<rect x='${x + i * 170}' y='${y - 10}' width='12' height='12' fill='${c}'/>${txt(x + i * 170 + 18, y, n)}`).join('');

function ejeY(max, pasos, fmt, ancho = W - M.r) {
    let s = '';
    for (let i = 0; i <= pasos; i++) {
        const v = (max / pasos) * i, y = H - M.b - ((H - M.t - M.b) * i) / pasos;
        s += `<line x1='${M.l}' x2='${ancho}' y1='${y}' y2='${y}' stroke='#e3e3e3'/>` + txt(M.l - 8, y + 4, fmt(v), "text-anchor='end'");
    }
    return s;
}

// 1. Facturas por mes y porcentaje con atraso
function porMes() {
    const d = eda.porMes, max = 20, iw = W - M.l - M.r, bw = iw / d.length;
    const y = (v) => H - M.b - ((H - M.t - M.b) * v) / max;
    const yp = (p) => H - M.b - (H - M.t - M.b) * p;
    let s = ejeY(max, 4, (v) => v.toFixed(0));
    d.forEach((m, i) => {
        const x = M.l + i * bw + bw * 0.15, w = bw * 0.7;
        s += `<rect x='${x}' y='${y(m.n - m.atr)}' width='${w}' height='${y(0) - y(m.n - m.atr)}' fill='${AZUL}'/>`;
        s += `<rect x='${x}' y='${y(m.n)}' width='${w}' height='${y(m.n - m.atr) - y(m.n)}' fill='${ROJO}'/>`;
        s += txt(x + w / 2, H - M.b + 14, m.mes.slice(2).replace('-', '/'), `text-anchor='end' transform='rotate(-45 ${x + w / 2} ${H - M.b + 14})' font-size='11'`);
    });
    s += `<polyline fill='none' stroke='${TEXTO}' stroke-width='2' points='${d.map((m, i) => `${M.l + i * bw + bw / 2},${yp(m.atr / m.n)}`).join(' ')}'/>`;
    d.forEach((m, i) => { s += `<circle cx='${M.l + i * bw + bw / 2}' cy='${yp(m.atr / m.n)}' r='3' fill='${TEXTO}'/>`; });
    for (const p of [0, 0.5, 1]) s += txt(W - M.r + 4, yp(p) + 4, `${p * 100}%`, "font-size='11'");
    s += txt(18, H / 2, 'Facturas', `transform='rotate(-90 18 ${H / 2})' text-anchor='middle'`);
    s += leyenda([[AZUL, 'Pagada a tiempo'], [ROJO, 'Con atraso'], [TEXTO, '% con atraso (eje der.)']], 150, H - 8);
    return svg('Facturas por mes facturado y porcentaje con atraso', s);
}

// 2. Distribución de días de atraso
function rangos() {
    const d = eda.rangos, max = 70, iw = W - M.l - M.r, bw = iw / d.length;
    const y = (v) => H - M.b - ((H - M.t - M.b) * v) / max;
    let s = ejeY(max, 7, (v) => v.toFixed(0));
    d.forEach(([n, pag, pen], i) => {
        const x = M.l + i * bw + bw * 0.2, w = bw * 0.6;
        s += `<rect x='${x}' y='${y(pag)}' width='${w}' height='${y(0) - y(pag)}' fill='${AZUL}'/>`;
        if (pen) s += `<rect x='${x}' y='${y(pag + pen)}' width='${w}' height='${y(pag) - y(pag + pen)}' fill='${GRIS}'/>`;
        s += txt(x + w / 2, y(pag + pen) - 6, pag + pen, "text-anchor='middle' font-weight='bold'");
        s += txt(x + w / 2, H - M.b + 18, n, "text-anchor='middle' font-size='11'");
    });
    s += txt(18, H / 2, 'Facturas', `transform='rotate(-90 18 ${H / 2})' text-anchor='middle'`);
    s += leyenda([[AZUL, 'Pagadas'], [GRIS, 'Pendientes al 30/11/2026']], 220, H - 14);
    return svg('Días entre el vencimiento y el pago', s);
}

// 3. Barras horizontales de porcentaje de atraso por grupo
function barrasPct(titulo, filas) {
    const L = 230, iw = W - L - 80, bh = Math.min(48, (H - M.t - 40) / filas.length);
    let s = '';
    filas.forEach(([n, cant, p], i) => {
        const y = M.t + 10 + i * bh;
        s += txt(L - 10, y + bh * 0.45 + 4, `${n} (n=${cant})`, "text-anchor='end'");
        s += `<rect x='${L}' y='${y}' width='${iw}' height='${bh * 0.65}' fill='#eef2f6'/>`;
        s += `<rect x='${L}' y='${y}' width='${iw * p}' height='${bh * 0.65}' fill='${p >= 0.66 ? ROJO : AZUL}'/>`;
        s += txt(L + iw * p + 6, y + bh * 0.45 + 2, `${Math.round(p * 100)}%`, "font-weight='bold'");
    });
    return svg(titulo, s);
}

// 4. Deuda pendiente por cliente
function deuda() {
    const d = [...eda.porCliente].filter((c) => c.deuda > 0).sort((a, b) => b.deuda - a.deuda).slice(0, 10);
    const L = 110, iw = W - L - 120, bh = (H - M.t - 30) / d.length, max = 7000;
    let s = '';
    d.forEach((c, i) => {
        const y = M.t + 5 + i * bh;
        s += txt(L - 10, y + bh * 0.45 + 4, `Cliente ${c.id}`, "text-anchor='end'");
        s += `<rect x='${L}' y='${y}' width='${(iw * c.deuda) / max}' height='${bh * 0.65}' fill='${ROJO}'/>`;
        s += txt(L + (iw * c.deuda) / max + 6, y + bh * 0.45 + 4, `L ${c.deuda.toLocaleString('en-US')} · ${c.pend} facturas`);
    });
    return svg('Los 10 clientes con mayor deuda pendiente', s);
}


// 6. Comparación de modelos en el periodo de prueba
function comparacion() {
    const modelos = Object.entries(metricas.evaluacionPrincipal);
    const nombresMetricas = [['recall', 'Recall'], ['precision', 'Precisión'], ['f1', 'F1'], ['auc', 'AUC']];
    const colores = [GRIS, AZUL, '#7FA7CF', ROJO];
    const iw = W - M.l - M.r, gw = iw / nombresMetricas.length, bw = (gw * 0.8) / modelos.length;
    const y = (v) => H - M.b - (H - M.t - M.b) * v;
    let s = ejeY(1, 4, (v) => v.toFixed(2));
    nombresMetricas.forEach(([k, etiqueta], g) => {
        modelos.forEach(([, r], m) => {
            const x = M.l + g * gw + gw * 0.1 + m * bw;
            s += `<rect x='${x}' y='${y(r[k])}' width='${bw - 3}' height='${y(0) - y(r[k])}' fill='${colores[m]}'/>`;
            s += txt(x + (bw - 3) / 2, y(r[k]) - 4, r[k].toFixed(2), "text-anchor='middle' font-size='10'");
        });
        s += txt(M.l + g * gw + gw / 2, H - M.b + 18, etiqueta, "text-anchor='middle' font-weight='bold'");
    });
    const nombresCortos = ['Regla simple', 'Reg. logística', 'Árbol', 'Random Forest'];
    s += nombresCortos.map((n, i) => `<rect x='${70 + i * 180}' y='${H - 24}' width='12' height='12' fill='${colores[i]}'/>${txt(88 + i * 180, H - 14, n)}`).join('');
    return svg('Comparación de modelos (prueba: julio a noviembre 2026)', s);
}

// 7. Peso de cada variable en la regresión logística
function coeficientes() {
    const nombres = {
        pendientes_vencidas: 'Facturas vencidas sin pagar', prom_dias_atraso_previo: 'Promedio de días de atraso',
        tasa_grave_previa: 'Atrasos graves anteriores', antiguedad_meses: 'Meses como cliente', precio_plan: 'Precio del plan',
        tiene_descuento: 'Tiene descuento', facturas_previas: 'Facturas anteriores', sin_historial: 'Cliente nuevo',
        dia_vencimiento: 'Día de vencimiento'
    };
    const d = Object.entries(metricas.coeficientes).sort((a, b) => b[1] - a[1]);
    const L = 250, cx = L + 230, esc = 280, bh = (H - M.t - 20) / d.length;
    let s = `<line x1='${cx}' x2='${cx}' y1='${M.t}' y2='${H - 15}' stroke='${GRIS}'/>`;
    d.forEach(([n, c], i) => {
        const y = M.t + 5 + i * bh, w = Math.abs(c) * esc;
        s += txt(L - 10, y + bh * 0.45 + 4, nombres[n] || n, "text-anchor='end'");
        s += `<rect x='${c >= 0 ? cx : cx - w}' y='${y}' width='${w}' height='${bh * 0.65}' fill='${c >= 0 ? ROJO : AZUL}'/>`;
        s += txt(c >= 0 ? cx + w + 6 : cx - w - 6, y + bh * 0.45 + 4, c.toFixed(2), `text-anchor='${c >= 0 ? 'start' : 'end'}'`);
    });
    return svg('Qué variables aumentan (rojo) o reducen (azul) el riesgo', s);
}

// 8. Aciertos entre los 5 clientes de mayor riesgo de cada mes
function top5() {
    const d = metricas.negocio.top5PorMes['Regresión logística'].filter((m) => m.gravesDelMes > 0);
    const max = 6, iw = W - M.l - M.r, bw = iw / d.length;
    const y = (v) => H - M.b - ((H - M.t - M.b) * v) / max;
    let s = ejeY(max, 6, (v) => v.toFixed(0));
    d.forEach((m, i) => {
        const x = M.l + i * bw + bw * 0.25, w = bw * 0.5;
        s += `<rect x='${x}' y='${y(m.revisados)}' width='${w}' height='${y(0) - y(m.revisados)}' fill='#eef2f6'/>`;
        s += `<rect x='${x}' y='${y(m.aciertos)}' width='${w}' height='${y(0) - y(m.aciertos)}' fill='${ROJO}'/>`;
        s += txt(x + w / 2, y(m.aciertos) - 6, `${m.aciertos} de ${m.revisados}`, "text-anchor='middle' font-weight='bold'");
        s += txt(x + w / 2, H - M.b + 18, m.mes.replace('2026-', '') + '/2026', "text-anchor='middle'");
        s += txt(x + w / 2, H - M.b + 34, `${m.gravesDelMes} graves en el mes`, "text-anchor='middle' font-size='11'");
    });
    s += txt(18, H / 2, 'Clientes', `transform='rotate(-90 18 ${H / 2})' text-anchor='middle'`);
    return svg('Los 5 clientes de mayor riesgo de cada mes que sí pasaron de 30 días', s);
}

(async () => {
    const graficas = {
        g1_mes: porMes(),
        g2_rangos: rangos(),
        g3_historial: barrasPct('Atraso de la factura según el historial del cliente', eda.porHistorial.map(([n, c, p]) => [n.replace('Tasa previa', 'Atraso previo'), c, p])),
        g4_variables: barrasPct('Porcentaje de facturas con atraso por grupo', [
            ...eda.porAntig.map(([n, c, p]) => [`Antigüedad ${n.toLowerCase()}`, c, p]),
            ...eda.porMetodo.filter(([n]) => n !== 'Sin dato').map(([n, [c, a]]) => [`Pago en ${n.toLowerCase()}`, c, a / c]),
            ...eda.porPlan.filter((p) => p.n > 5).map((p) => [`Plan ${p.plan}`, p.n, p.atr / p.n])
        ]),
        g5_deuda: deuda(),
        g6_comparacion: comparacion(),
        g7_coeficientes: coeficientes(),
        g8_top5: top5()
    };
    for (const [n, s] of Object.entries(graficas)) {
        await sharp(Buffer.from(s), { density: 192 }).flatten({ background: '#ffffff' }).trim({ threshold: 5 }).extend({ top: 20, bottom: 20, left: 20, right: 20, background: '#ffffff' }).png().toFile(path.join(__dirname, 'resultados', `${n}.png`));
    }
    console.log('listo');
})();
