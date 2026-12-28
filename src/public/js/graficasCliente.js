// Gráficas de la ficha del cliente: señal de la ONU, velocidad y consumo por día
(() => {
    const panel = document.getElementById('graficas');
    const pestana = document.getElementById('pestanaGraficas');
    if (!panel || !pestana || typeof Chart === 'undefined') return;

    const clienteId = panel.dataset.clienteId;
    const aviso = document.getElementById('avisoGraficas');
    const caja = document.getElementById('cajaGraficas');
    const total = document.getElementById('totalConsumo');
    const resumenSenal = document.getElementById('resumenSenal');
    const resumenVelocidad = document.getElementById('resumenVelocidad');
    const disponibilidad = document.getElementById('disponibilidadCliente');
    const NOMBRE_RANGO = { '24h': 'las últimas 24 horas', '7d': 'los últimos 7 días', '30d': 'los últimos 30 días' };
    const ZONA = 'America/Tegucigalpa';
    const COLOR = { bajada: '#257de0', subida: '#f47230', referencia: '#8a8a8a', mala: '#b3261e', texto: '#666666', reja: '#e9ecef' };
    const graficas = {};
    let rangoActual = '24h';
    let cargada = false;

    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = COLOR.texto;

    // En el eje va corto; en el recuadro al pasar el mouse va la fecha completa
    const formatoEje = {
        '24h': { hour: '2-digit', minute: '2-digit' },
        '7d': { day: 'numeric', month: 'short' },
        '30d': { day: 'numeric', month: 'short' }
    };
    const formatoCompleto = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
    const fecha = (iso, formato) => new Date(iso).toLocaleString('es-HN', { timeZone: ZONA, ...formato });
    const etiquetaDia = (dia) => new Date(`${dia}T12:00:00`).toLocaleDateString('es-HN', { day: 'numeric', month: 'short' });
    const numero = (valor, decimales = 2) => Number(valor).toLocaleString('es-HN', { maximumFractionDigits: decimales });
    const tamano = (gb) => (gb >= 1 ? `${numero(gb)} GB` : `${numero(gb * 1000, 0)} MB`);

    const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const duracion = (minutos) => {
        const d = Math.floor(minutos / 1440);
        const h = Math.floor((minutos % 1440) / 60);
        const m = Math.round(minutos % 60);
        if (d) return `${d} d ${h} h`;
        if (h) return `${h} h ${m} min`;
        return `${m} min`;
    };
    const claseDisponibilidad = (p) => (p >= 99 ? 'text-success' : p >= 95 ? 'text-warning' : 'text-danger');

    const mostrarDisponibilidad = ({ rango: r, mes }, rango) => {
        if (!r.medidas && !mes.medidas) {
            disponibilidad.innerHTML = '<span class="text-muted">Sin datos de la ONU. ¿Tiene una ONU vinculada?</span>';
            return;
        }
        const numeroGrande = (d, texto) => (d.medidas
            ? `<div><span class="fs-4 fw-semibold ${claseDisponibilidad(d.porcentaje)}">${numero(d.porcentaje, 1)} %</span>
                 <div class="text-muted">${texto}</div></div>`
            : '');
        const MAX = 5;
        const caidas = r.caidas.slice(0, MAX).map((c) => `
            <li class="d-flex justify-content-between gap-2 border-bottom py-1">
                <span>${escapar(fecha(c.desde, formatoCompleto))} → ${c.hasta ? escapar(fecha(c.hasta, formatoCompleto)) : '<span class="badge bg-danger">sigue apagada</span>'}</span>
                <span class="text-nowrap fw-semibold">${duracion(c.minutos)}</span>
            </li>`).join('');
        disponibilidad.innerHTML = `
            <div class="d-flex flex-wrap gap-4 mb-2">
                ${numeroGrande(r, `en ${NOMBRE_RANGO[rango]}`)}
                ${numeroGrande(mes, 'en lo que va del mes')}
            </div>
            ${r.caidas.length
                ? `<div class="text-muted mb-1">${r.caidas.length === 1 ? '1 caída' : `${r.caidas.length} caídas`}, ${duracion(r.minutosApagada)} en total:</div>
                   <ul class="list-unstyled mb-0">${caidas}</ul>
                   ${r.caidas.length > MAX ? `<div class="text-muted mt-1">y ${r.caidas.length - MAX} más</div>` : ''}`
                : (r.medidas ? '<div class="text-muted">Sin caídas en este rango.</div>' : '')}
            <div class="text-muted mt-1">Se calcula con las mediciones de cada 5 minutos; si el servidor no midió, ese tiempo no cuenta.</div>`;
    };

    const ejes = (sufijo, extra = {}, ejeX = {}) => ({
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: Math.max(3, Math.min(8, Math.floor(panel.clientWidth / 90))), ...ejeX } },
        y: { grid: { color: COLOR.reja }, border: { display: false }, ticks: { callback: (v) => `${numero(v, 1)} ${sufijo}` }, ...extra }
    });
    const opcionesBase = (sufijo, ejesExtra, { ejeX, titulo, cuadros = false } = {}) => ({
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: { padding: { right: 8 } },
        interaction: { mode: 'index', intersect: false },
        scales: ejes(sufijo, ejesExtra, ejeX),
        plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: cuadros ? 12 : 2 } },
            tooltip: {
                filter: (item) => !item.dataset.esReferencia && item.parsed.y !== null,
                callbacks: {
                    ...(titulo ? { title: titulo } : {}),
                    label: (c) => `${c.dataset.label}: ${numero(c.parsed.y)} ${sufijo}`
                }
            }
        }
    });
    const linea = (label, datos, color) => ({
        label, data: datos, borderColor: color, backgroundColor: color,
        borderWidth: 2, pointHoverRadius: 4, tension: 0.25, spanGaps: false,
        // Un punto sin vecinos no forma línea: se dibuja como punto para que se vea
        pointRadius: (ctx) => {
            const i = ctx.dataIndex;
            return datos[i] !== null && (datos[i - 1] ?? null) === null && (datos[i + 1] ?? null) === null ? 4 : 0;
        }
    });
    const referencia = (label, valor, largo, color) => ({
        label, data: Array(largo).fill(valor), borderColor: color, backgroundColor: color,
        borderWidth: 1, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0, esReferencia: true
    });

    /** Muestra un texto en lugar de la gráfica cuando no hay datos para ella. */
    const marcarVacia = (canvasId, vacia, texto) => {
        const contenedor = document.getElementById(canvasId).parentElement;
        let nota = contenedor.querySelector('.sin-datos');
        if (!nota) {
            nota = document.createElement('div');
            nota.className = 'sin-datos position-absolute top-50 start-50 translate-middle text-muted small text-center';
            contenedor.appendChild(nota);
        }
        nota.textContent = texto;
        nota.classList.toggle('d-none', !vacia);
        document.getElementById(canvasId).classList.toggle('invisible', vacia);
    };

    const dibujar = (id, configuracion) => {
        graficas[id]?.destroy();
        graficas[id] = new Chart(document.getElementById(id), configuracion);
    };

    const mostrar = (datos) => {
        const { serie, consumo, plan, rango } = datos;
        if (datos.disponibilidad) mostrarDisponibilidad(datos.disponibilidad, rango);
        const etiquetas = serie.map((p) => p.fecha);
        // Con 7 o 30 días se muestra cada día una sola vez en el eje,
        // saltando días si no caben (en el celular)
        const inicioDeDia = etiquetas
            .map((iso, i) => (i === 0 || fecha(etiquetas[i - 1], formatoEje[rango]) !== fecha(iso, formatoEje[rango]) ? i : -1))
            .filter((i) => i >= 0);
        const ejeX = {
            autoSkip: rango === '24h',
            callback(valor, i) {
                if (rango === '24h') return fecha(etiquetas[i], formatoEje[rango]);
                const caben = Math.max(2, Math.floor(this.chart.width / 70));
                // El primer día suele empezar a medias: si su etiqueta queda pegada a la siguiente, se omite
                const dias = inicioDeDia[1] !== undefined && inicioDeDia[1] < etiquetas.length / caben / 2 ? inicioDeDia.slice(1) : inicioDeDia;
                const salto = Math.ceil(dias.length / caben);
                const posicion = dias.indexOf(i);
                return posicion >= 0 && posicion % salto === 0 ? fecha(etiquetas[i], formatoEje[rango]) : null;
            }
        };
        const opcionesTiempo = { ejeX, titulo: (items) => fecha(etiquetas[items[0].dataIndex], formatoCompleto) };

        const rx = serie.map((p) => p.rx);
        const hayRx = rx.some((v) => v !== null);
        dibujar('graficaSenal', {
            type: 'line',
            data: {
                labels: etiquetas,
                datasets: [
                    linea('Señal', rx, COLOR.bajada),
                    referencia('Regular (-25)', -25, serie.length, COLOR.referencia),
                    referencia('Mala (-27)', -27, serie.length, COLOR.mala)
                ]
            },
            options: opcionesBase('dBm', { suggestedMin: -30, suggestedMax: -15 }, opcionesTiempo)
        });
        marcarVacia('graficaSenal', !hayRx, 'Sin datos de señal. ¿Tiene una ONU vinculada?');

        const bajada = serie.map((p) => p.bajadaMbps);
        const hayTrafico = bajada.some((v) => v !== null);
        const datasetsVelocidad = [linea('Bajada', bajada, COLOR.bajada), linea('Subida', serie.map((p) => p.subidaMbps), COLOR.subida)];
        if (plan?.bajadaMbps) datasetsVelocidad.push(referencia(`Plan (${plan.bajadaMbps} Mbps)`, plan.bajadaMbps, serie.length, COLOR.referencia));
        dibujar('graficaVelocidad', {
            type: 'line',
            data: { labels: etiquetas, datasets: datasetsVelocidad },
            options: opcionesBase('Mbps', { beginAtZero: true }, opcionesTiempo)
        });
        marcarVacia('graficaVelocidad', !hayTrafico, 'Sin datos de tráfico. ¿El cliente tiene la IP de su cola?');

        const barras = (label, valores, color) => ({
            label, data: valores, backgroundColor: color, borderRadius: 4, borderSkipped: 'start',
            borderColor: '#ffffff', borderWidth: 1, maxBarThickness: 28
        });
        dibujar('graficaConsumo', {
            type: 'bar',
            data: {
                labels: consumo.dias.map((d) => etiquetaDia(d.dia)),
                datasets: [
                    barras('Bajada', consumo.dias.map((d) => d.bajadaGb), COLOR.bajada),
                    barras('Subida', consumo.dias.map((d) => d.subidaGb), COLOR.subida)
                ]
            },
            options: opcionesBase('GB', { beginAtZero: true }, { cuadros: true })
        });
        marcarVacia('graficaConsumo', !consumo.dias.length, 'Sin consumo registrado en este rango.');
        const { senal, bajada: vBajada, subida: vSubida, consumoDiario } = datos.resumen || {};
        resumenSenal.textContent = senal
            ? `Promedio ${numero(senal.promedio)} dBm · peor ${numero(senal.minimo)} · mejor ${numero(senal.maximo)}`
            : '';
        resumenVelocidad.textContent = vBajada
            ? `Bajada: promedio ${numero(vBajada.promedio)} Mbps, máximo ${numero(vBajada.maximo)}`
                + (vSubida ? ` · Subida: promedio ${numero(vSubida.promedio)} Mbps, máximo ${numero(vSubida.maximo)}` : '')
            : '';
        total.textContent = consumoDiario
            ? `Total: ${tamano(consumo.total.bajadaGb)} de bajada · ${tamano(consumo.total.subidaGb)} de subida`
                + ` · Promedio por día: ${tamano(consumoDiario.bajadaGb)} de bajada · ${tamano(consumoDiario.subidaGb)} de subida`
            : '';
    };

    const avisar = (texto) => {
        aviso.textContent = texto;
        aviso.classList.toggle('d-none', !texto);
        caja.classList.toggle('d-none', Boolean(texto));
    };

    const cargar = async (rango) => {
        rangoActual = rango;
        panel.querySelectorAll('[data-rango]').forEach((b) => b.classList.toggle('active', b.dataset.rango === rango));
        try {
            const respuesta = await fetch(`/mediciones/clientes/${clienteId}?rango=${rango}`, { headers: { Accept: 'application/json' } });
            const datos = await respuesta.json();
            if (rango !== rangoActual) return;
            if (!respuesta.ok || !datos.success) return avisar(datos.error || 'No se pudieron cargar las gráficas.');
            if (!datos.hayDatos) {
                return avisar('Todavía no hay mediciones de este cliente. El sistema guarda una cada 5 minutos si tiene ONU vinculada o la IP de su cola.');
            }
            avisar('');
            mostrar(datos);
        } catch {
            avisar('No se pudieron cargar las gráficas.');
        }
    };

    pestana.addEventListener('shown.bs.tab', () => {
        if (!cargada) {
            cargada = true;
            cargar(rangoActual);
        }
    });
    panel.querySelectorAll('[data-rango]').forEach((boton) => {
        boton.addEventListener('click', () => cargar(boton.dataset.rango));
    });
})();
