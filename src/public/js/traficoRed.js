// Tráfico total de la red en el dashboard: suma de todos los clientes y la capacidad del enlace
(() => {
    const tarjeta = document.getElementById('traficoRed');
    if (!tarjeta || typeof Chart === 'undefined') return;

    const resumen = document.getElementById('resumenRed');
    const nota = document.getElementById('notaRed');
    const ZONA = 'America/Tegucigalpa';
    const COLOR = { bajada: '#257de0', subida: '#f47230', enlace: '#b3261e', texto: '#666666', reja: '#e9ecef' };
    let grafica = null;

    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    let rangoActual = '24h';

    const numero = (v, d = 1) => Number(v).toLocaleString('es-HN', { maximumFractionDigits: d });
    const fecha = (iso, formato) => new Date(iso).toLocaleString('es-HN', { timeZone: ZONA, ...formato });
    const formatoEje = { '24h': { hour: '2-digit', minute: '2-digit' }, '7d': { day: 'numeric', month: 'short' } };
    const formatoCompleto = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };

    const linea = (label, datos, color, extra = {}) => ({
        label, data: datos, borderColor: color, backgroundColor: color,
        borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, spanGaps: false, ...extra
    });

    const dibujar = (datos) => {
        const { serie, rango, capacidadMbps } = datos;
        const fechas = serie.map((p) => p.fecha);
        const inicioDeDia = fechas
            .map((iso, i) => (i === 0 || fecha(fechas[i - 1], formatoEje['7d']) !== fecha(iso, formatoEje['7d']) ? i : -1))
            .filter((i) => i >= 0);
        const conjuntos = [
            linea('Bajada', serie.map((p) => p.bajadaMbps), COLOR.bajada),
            linea('Subida', serie.map((p) => p.subidaMbps), COLOR.subida)
        ];
        if (rango === '7d') {
            // En 7 días cada punto es el promedio de una hora; el pico se ve aparte
            conjuntos.push(linea('Pico de bajada', serie.map((p) => p.picoBajadaMbps), COLOR.bajada, { borderWidth: 1, borderDash: [2, 3] }));
        }
        if (capacidadMbps) {
            conjuntos.push(linea(`Enlace (${numero(capacidadMbps, 0)} Mbps)`, fechas.map(() => capacidadMbps), COLOR.enlace,
                { borderWidth: 1, borderDash: [6, 4], pointHoverRadius: 0, esReferencia: true }));
        }
        grafica?.destroy();
        grafica = new Chart(document.getElementById('graficaRed'), {
            type: 'line',
            data: { labels: fechas, datasets: conjuntos },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                layout: { padding: { right: 8 } },
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: {
                            color: COLOR.texto, maxRotation: 0, autoSkip: rango === '24h',
                            // Menos etiquetas en pantallas angostas para que no se monten
                            maxTicksLimit: Math.max(3, Math.min(8, Math.floor(tarjeta.clientWidth / 90))),
                            callback(valor, i) {
                                if (rango === '24h') return fecha(fechas[i], formatoEje['24h']);
                                const caben = Math.max(2, Math.floor(this.chart.width / 70));
                                // El primer día suele empezar a medias: si su etiqueta queda pegada a la siguiente, se omite
                                const dias = inicioDeDia[1] !== undefined && inicioDeDia[1] < fechas.length / caben / 2 ? inicioDeDia.slice(1) : inicioDeDia;
                                const salto = Math.ceil(dias.length / caben);
                                const posicion = dias.indexOf(i);
                                return posicion >= 0 && posicion % salto === 0 ? fecha(fechas[i], formatoEje['7d']) : null;
                            }
                        }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: COLOR.reja },
                        border: { display: false },
                        ticks: { color: COLOR.texto, callback: (v) => `${numero(v)} Mbps` }
                    }
                },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 2, color: COLOR.texto } },
                    tooltip: {
                        filter: (item) => !item.dataset.esReferencia && item.parsed.y !== null,
                        callbacks: {
                            title: (items) => fecha(fechas[items[0].dataIndex], formatoCompleto),
                            label: (c) => `${c.dataset.label}: ${numero(c.parsed.y, 2)} Mbps`
                        }
                    }
                }
            }
        });
    };

    const mostrarResumen = (datos) => {
        const r = datos.resumen;
        if (!r) {
            resumen.textContent = 'Sin datos en este rango.';
            return;
        }
        const partes = [
            `Pico: <strong>${numero(r.picoMbps)} Mbps</strong> el ${fecha(r.picoFecha, formatoCompleto)}`,
            `promedio ${numero(r.promedioBajadaMbps)} Mbps de bajada y ${numero(r.promedioSubidaMbps)} de subida`
        ];
        if (r.usoPico !== null) {
            const clase = r.usoPico >= 90 ? 'text-danger' : r.usoPico >= 70 ? 'text-warning' : 'text-success';
            partes.push(`el pico usó <strong class="${clase}">${r.usoPico} %</strong> del enlace`);
        }
        resumen.innerHTML = partes.join(' · ');
    };

    const cargar = async (rango) => {
        rangoActual = rango;
        tarjeta.querySelectorAll('[data-rango-red]').forEach((b) => b.classList.toggle('active', b.dataset.rangoRed === rango));
        try {
            const respuesta = await fetch(`/mediciones/red?rango=${rango}`, { headers: { Accept: 'application/json' } });
            const datos = await respuesta.json();
            if (rango !== rangoActual) return;
            if (!respuesta.ok || !datos.success) {
                resumen.textContent = datos.error || 'No se pudo cargar el tráfico de la red.';
                return;
            }
            if (!datos.hayDatos) {
                resumen.textContent = 'Todavía no hay mediciones de tráfico. Se guarda una cada 5 minutos.';
                return;
            }
            mostrarResumen(datos);
            dibujar(datos);
            nota.innerHTML = `Suma de las colas de ${datos.clientes} clientes con IP en el MikroTik (promedios de 5 minutos).`
                + (datos.capacidadMbps ? '' : ' Ponga la capacidad de su enlace en <a href="/configuracion?tab=general">Configuración</a> para ver qué tan cerca del límite está.');
        } catch {
            resumen.textContent = 'No se pudo cargar el tráfico de la red.';
        }
    };

    tarjeta.querySelectorAll('[data-rango-red]').forEach((b) => b.addEventListener('click', () => cargar(b.dataset.rangoRed)));
    cargar(rangoActual);
})();
