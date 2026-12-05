// Entrena y compara modelos para predecir si una factura pasará de 30 días de atraso.
// Entrada: datos/dataset_morosidad.csv (generado por etl.js, corte 30/11/2026)
// Salida:  resultados/metricas.json y ../src/domain/riesgo/modelo-entrenado.json
const fs = require('fs');
const path = require('path');
const { DecisionTreeClassifier } = require('ml-cart');
const { RandomForestClassifier } = require('ml-random-forest');

const {
    NOMBRES_CARACTERISTICAS, construirCaracteristicas, etiquetaAtrasoGrave, aVector
} = require('../src/domain/riesgo/caracteristicas');
const { probabilidad } = require('../src/domain/riesgo/modeloRiesgo');

const FECHA_CORTE = '2026-11-30';
const MES_FIN_ENTRENAMIENTO = '2026-06'; // entrenamiento hasta junio, prueba de julio a noviembre
const UMBRAL = 0.5;
const SEMILLA = 42;

// ---------- 1. Datos ----------
function leerCsv(archivo) {
    const [encabezado, ...lineas] = fs.readFileSync(archivo, 'utf8').trim().split('\n');
    const columnas = encabezado.split(',');
    return lineas.map((l) => Object.fromEntries(l.split(',').map((v, i) => [columnas[i], v])));
}

function construirDataset(facturas) {
    const porCliente = new Map();
    for (const f of facturas) {
        if (!porCliente.has(f.cliente_id)) porCliente.set(f.cliente_id, []);
        porCliente.get(f.cliente_id).push({
            id: Number(f.id),
            clienteId: Number(f.cliente_id),
            mesFacturado: f.mes_facturado,
            fechaVencimiento: f.fecha_vencimiento,
            fechaPago: f.pagada === '1' ? f.fecha_pago : null,
            precioPlan: Number(f.precio_plan),
            descuento: Number(f.descuento_monto),
            monto: Number(f.monto) - Number(f.descuento_monto),
            diaVencimiento: Number(f.dia_vencimiento)
        });
    }
    const filas = [];
    let sinEtiqueta = 0;
    for (const historial of porCliente.values()) {
        for (const factura of historial) {
            const etiqueta = etiquetaAtrasoGrave(factura, FECHA_CORTE);
            if (etiqueta === null) { sinEtiqueta++; continue; }
            const x = construirCaracteristicas(historial, factura);
            filas.push({ ...factura, x, vector: aVector(x), y: etiqueta });
        }
    }
    return { filas, sinEtiqueta };
}

// ---------- 2. Modelos ----------
const media = (v) => v.reduce((s, x) => s + x, 0) / v.length;
const desviacion = (v) => { const m = media(v); return Math.sqrt(media(v.map((x) => (x - m) ** 2))) || 0; };

// Regresión logística con descenso de gradiente, regularización L2 y pesos por clase
function entrenarLogistica(X, y, { pasos = 3000, tasa = 0.1, lambda = 0.05 } = {}) {
    const k = X[0].length;
    const medias = [...Array(k)].map((_, j) => media(X.map((f) => f[j])));
    const desviaciones = [...Array(k)].map((_, j) => desviacion(X.map((f) => f[j])));
    const Z = X.map((f) => f.map((v, j) => (desviaciones[j] === 0 ? 0 : (v - medias[j]) / desviaciones[j])));
    const positivos = y.filter((v) => v === 1).length;
    const peso = (v) => y.length / (2 * (v === 1 ? positivos : y.length - positivos));

    let w = Array(k).fill(0);
    let b = 0;
    for (let paso = 0; paso < pasos; paso++) {
        const gw = Array(k).fill(0);
        let gb = 0;
        Z.forEach((z, i) => {
            const p = 1 / (1 + Math.exp(-(z.reduce((s, x, j) => s + x * w[j], b))));
            const error = (p - y[i]) * peso(y[i]);
            z.forEach((x, j) => { gw[j] += error * x; });
            gb += error;
        });
        w = w.map((wj, j) => wj - tasa * (gw[j] / y.length + lambda * wj));
        b -= tasa * (gb / y.length);
    }
    const modelo = { caracteristicas: [...NOMBRES_CARACTERISTICAS], medias, desviaciones, coeficientes: w, intercepto: b };
    return { modelo, probabilidades: (Xn) => Xn.map((f) => probabilidad(modelo, f)) };
}

function entrenarArbol(X, y) {
    const arbol = new DecisionTreeClassifier({ gainFunction: 'gini', maxDepth: 3, minNumSamples: 5 });
    arbol.train(X, y);
    // Probabilidad = proporción de atrasos graves en la hoja
    return { probabilidades: (Xn) => Xn.map((f) => arbol.root.classify(f).get(0, 1)) };
}

function entrenarBosque(X, y) {
    const bosque = new RandomForestClassifier({
        nEstimators: 100, maxFeatures: 0.7, replacement: true, seed: SEMILLA,
        treeOptions: { maxDepth: 4, minNumSamples: 5 }
    });
    bosque.train(X, y);
    return { probabilidades: (Xn) => bosque.predictProbability(Xn, 1) };
}

// Línea base: lo que haría el administrador sin modelo
// "si el cliente ya debe facturas vencidas, va a volver a atrasarse"
function reglaSimple() {
    const i = NOMBRES_CARACTERISTICAS.indexOf('pendientes_vencidas');
    return { probabilidades: (Xn) => Xn.map((f) => (f[i] > 0 ? 1 : 0)) };
}

const MODELOS = {
    'Regla simple (línea base)': reglaSimple,
    'Regresión logística': entrenarLogistica,
    'Árbol de decisión': entrenarArbol,
    'Random Forest': entrenarBosque
};

// ---------- 3. Métricas ----------
function auc(y, p) {
    const pos = p.filter((_, i) => y[i] === 1);
    const neg = p.filter((_, i) => y[i] === 0);
    let suma = 0;
    const comparar = (a, b) => {
        if (a > b) return 1;
        return a === b ? 0.5 : 0;
    };
    for (const a of pos) for (const b of neg) suma += comparar(a, b);
    return suma / (pos.length * neg.length);
}

function metricas(y, p, umbral = UMBRAL) {
    const pred = p.map((v) => (v >= umbral ? 1 : 0));
    const vp = pred.filter((v, i) => v === 1 && y[i] === 1).length;
    const fp = pred.filter((v, i) => v === 1 && y[i] === 0).length;
    const fn = pred.filter((v, i) => v === 0 && y[i] === 1).length;
    const vn = pred.filter((v, i) => v === 0 && y[i] === 0).length;
    const precision = vp / (vp + fp || 1);
    const recall = vp / (vp + fn || 1);
    return {
        exactitud: (vp + vn) / y.length, precision, recall,
        f1: (2 * precision * recall) / (precision + recall || 1),
        auc: auc(y, p), matriz: { vp, fp, fn, vn }
    };
}

const redondear = (o) => JSON.parse(JSON.stringify(o, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));

// ---------- 4. Evaluación ----------
const { filas, sinEtiqueta } = construirDataset(leerCsv(path.join(__dirname, 'datos/dataset_morosidad.csv')));
const separar = (fin, inicioPrueba = fin, finPrueba = '9999') => ({
    entrenamiento: filas.filter((f) => f.mesFacturado.slice(0, 7) <= fin),
    prueba: filas.filter((f) => f.mesFacturado.slice(0, 7) > inicioPrueba && f.mesFacturado.slice(0, 7) <= finPrueba)
});

function evaluar(entrenamiento, prueba) {
    const X = entrenamiento.map((f) => f.vector);
    const y = entrenamiento.map((f) => f.y);
    const resultado = {};
    for (const [nombre, entrenar] of Object.entries(MODELOS)) {
        const p = entrenar(X, y).probabilidades(prueba.map((f) => f.vector));
        resultado[nombre] = metricas(prueba.map((f) => f.y), p);
    }
    return resultado;
}

const principal = separar(MES_FIN_ENTRENAMIENTO);
const evaluacionPrincipal = evaluar(principal.entrenamiento, principal.prueba);

// Validación temporal en tres cortes para ver qué tan estables son los resultados
const cortes = [['2026-04', '2026-06'], ['2026-06', '2026-08'], ['2026-08', '2026-11']];
const porCorte = cortes.map(([fin, finPrueba]) => {
    const s = separar(fin, fin, finPrueba);
    return { entrenamientoHasta: fin, pruebaHasta: finPrueba, n: s.prueba.length, resultados: evaluar(s.entrenamiento, s.prueba) };
});
const promedioTemporal = Object.fromEntries(Object.keys(MODELOS).map((m) => [m,
    Object.fromEntries(['recall', 'precision', 'f1', 'auc'].map((k) => [k, media(porCorte.map((c) => c.resultados[m][k]))]))]));

// ---------- 5. Modelo final ----------
// Se elige la regresión logística: sus resultados están a la par de los demás,
// da una probabilidad calibrada y se puede explicar variable por variable.
// ---------- 4b. Vista de negocio sobre el periodo de prueba ----------
// Cada mes el administrador revisa a los 5 clientes con más riesgo: ¿cuántos sí caen en atraso grave?
function topPorMes(probabilidades, k = 5) {
    const meses = [...new Set(principal.prueba.map((f) => f.mesFacturado.slice(0, 7)))].sort();
    return meses.map((mes) => {
        const delMes = principal.prueba.map((f, i) => ({ ...f, p: probabilidades[i] })).filter((f) => f.mesFacturado.startsWith(mes));
        const top = delMes.sort((a, b) => b.p - a.p).slice(0, k);
        return { mes, revisados: top.length, aciertos: top.filter((f) => f.y === 1).length, gravesDelMes: delMes.filter((f) => f.y === 1).length };
    });
}
const Xtr = principal.entrenamiento.map((f) => f.vector);
const ytr = principal.entrenamiento.map((f) => f.y);
const Xte = principal.prueba.map((f) => f.vector);
const yte = principal.prueba.map((f) => f.y);
const pLogistica = entrenarLogistica(Xtr, ytr).probabilidades(Xte);
const pBosque = entrenarBosque(Xtr, ytr).probabilidades(Xte);
const pRegla = reglaSimple().probabilidades(Xte);
const montoGrave = principal.prueba.filter((f) => f.y === 1).reduce((s, f) => s + f.monto, 0);
const montoDetectado = (p, umbral) => principal.prueba.filter((f, i) => f.y === 1 && p[i] >= umbral).reduce((s, f) => s + f.monto, 0);
const negocio = {
    top5PorMes: { 'Regresión logística': topPorMes(pLogistica), 'Random Forest': topPorMes(pBosque) },
    logisticaPorUmbral: Object.fromEntries([0.3, 0.4, 0.5, 0.7].map((u) => [u, metricas(yte, pLogistica, u)])),
    montoAtrasoGravePrueba: montoGrave,
    montoDetectado: {
        'Regla simple (línea base)': montoDetectado(pRegla, 0.5),
        'Regresión logística (umbral 0.4)': montoDetectado(pLogistica, 0.4),
        'Random Forest': montoDetectado(pBosque, 0.5)
    },
    probabilidadesPrueba: principal.prueba.map((f, i) => ({ mes: f.mesFacturado.slice(0, 7), y: f.y, logistica: pLogistica[i], regla: pRegla[i] }))
};

const final = entrenarLogistica(filas.map((f) => f.vector), filas.map((f) => f.y));
const modeloExportado = {
    nombre: 'Regresión logística - riesgo de atraso mayor a 30 días',
    entrenadoCon: { facturas: filas.length, fechaCorte: FECHA_CORTE },
    ...final.modelo,
    umbrales: { medio: 0.4, alto: 0.7 }
};
fs.writeFileSync(path.join(__dirname, '../src/domain/riesgo/modelo-entrenado.json'), JSON.stringify(redondear(modeloExportado), null, 2) + '\n');

const resumen = redondear({
    fechaCorte: FECHA_CORTE,
    objetivo: 'atraso_grave: 1 si la factura pasa de 30 días de atraso',
    dataset: {
        etiquetadas: filas.length, sinEtiqueta,
        positivas: filas.filter((f) => f.y === 1).length,
        entrenamiento: principal.entrenamiento.length, prueba: principal.prueba.length,
        positivasPrueba: principal.prueba.filter((f) => f.y === 1).length
    },
    particion: `entrenamiento hasta ${MES_FIN_ENTRENAMIENTO}, prueba después`,
    umbral: UMBRAL,
    evaluacionPrincipal,
    validacionTemporal: { cortes: porCorte, promedio: promedioTemporal },
    negocio,
    coeficientes: Object.fromEntries(final.modelo.caracteristicas.map((n, i) => [n, final.modelo.coeficientes[i]]))
});
fs.writeFileSync(path.join(__dirname, 'resultados/metricas.json'), JSON.stringify(resumen, null, 2) + '\n');

console.log('Dataset:', resumen.dataset);
console.table(Object.fromEntries(Object.entries(resumen.evaluacionPrincipal).map(([m, r]) => [m, { ...r, matriz: `${r.matriz.vp}/${r.matriz.fp}/${r.matriz.fn}/${r.matriz.vn}` }])));
console.log('Promedio validación temporal:');
console.table(resumen.validacionTemporal.promedio);
console.log('Coeficientes:', resumen.coeficientes);
console.log('Top 5 por mes:', JSON.stringify(resumen.negocio.top5PorMes));
console.table(Object.fromEntries(Object.entries(resumen.negocio.logisticaPorUmbral).map(([u, r]) => [u, { precision: r.precision, recall: r.recall, f1: r.f1, matriz: `${r.matriz.vp}/${r.matriz.fp}/${r.matriz.fn}/${r.matriz.vn}` }])));
console.log('Monto grave en prueba:', resumen.negocio.montoAtrasoGravePrueba, resumen.negocio.montoDetectado);
