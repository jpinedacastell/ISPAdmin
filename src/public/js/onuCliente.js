// Tarjeta de la ONU en la ficha del cliente: estado y señal en vivo desde la OLT
(() => {
    const caja = document.getElementById('onuCliente');
    if (!caja) return;
    const clienteId = caja.dataset.clienteId;
    const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
    const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const ESTADOS = {
        en_linea: ['En línea', 'bg-success'],
        apagada: ['Apagada', 'bg-secondary'],
        otro: ['Conectando', 'bg-warning text-dark'],
        desconocido: ['Sin dato', 'bg-light text-dark border'],
        no_esta: ['Ya no está en la OLT', 'bg-danger']
    };
    const SENAL = { buena: 'text-success', regular: 'text-warning', mala: 'text-danger fw-semibold' };
    const MODOS = { iphost: 'IP desde la OLT', router: 'Router', puente: 'Puente', manual: 'Puesta a mano' };

    const numero = (n) => Number(n).toLocaleString('es-HN', { maximumFractionDigits: 1 });
    const botonPing = '<button type="button" class="btn btn-sm btn-outline-primary text-nowrap" data-ping><i class="fas fa-satellite-dish me-1"></i>Ping</button>';

    const mostrarPing = (r) => {
        const clase = r.recibidos === 0 ? 'bg-danger' : r.recibidos < r.enviados ? 'bg-warning text-dark' : 'bg-success';
        const texto = r.recibidos === 0 ? 'Sin respuesta' : `${r.recibidos} de ${r.enviados} respondieron`;
        const paquetes = r.paquetes.map((p) => `<span class="badge ${p.ms === null ? 'text-bg-light border text-danger' : 'text-bg-light border'} fw-normal">${p.ms === null ? 'sin respuesta' : numero(p.ms) + ' ms'}</span>`).join(' ');
        return `
            <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
                <span class="badge ${clase}">${texto}</span>
                <span class="text-muted">a ${escapar(r.ip)}</span>
            </div>
            ${r.promedio !== null ? `<div class="mb-1">Promedio <strong>${numero(r.promedio)} ms</strong> <span class="text-muted">(mín ${numero(r.minimo)} · máx ${numero(r.maximo)})</span></div>` : ''}
            <div class="d-flex flex-wrap gap-1">${paquetes}</div>
            ${r.recibidos === 0 ? '<div class="text-muted mt-1">Algunos equipos en modo router no responden ping aunque el cliente tenga servicio. Revise también la señal y el consumo.</div>' : ''}`;
    };

    const hacerPing = async (boton) => {
        let salida = caja.querySelector('#resultadoPing');
        if (!salida) {
            salida = document.createElement('div');
            salida.id = 'resultadoPing';
            salida.className = 'mt-2 p-2 rounded bg-light';
            caja.appendChild(salida);
        }
        boton.disabled = true;
        salida.innerHTML = '<span class="text-muted"><i class="fas fa-spinner fa-spin me-1"></i>Haciendo ping desde el MikroTik…</span>';
        try {
            const r = await fetch(`/mikrotik/clientes/${clienteId}/ping`, { method: 'POST', headers: { 'CSRF-Token': csrf, Accept: 'application/json' } });
            const datos = await r.json().catch(() => ({}));
            salida.innerHTML = r.ok && datos.success
                ? mostrarPing(datos)
                : `<span class="text-danger">${escapar(datos.error || 'No se pudo hacer ping')}</span>`;
        } catch {
            salida.innerHTML = '<span class="text-danger">No se pudo hacer ping</span>';
        } finally {
            boton.disabled = false;
        }
    };

    caja.addEventListener('click', (e) => {
        const boton = e.target.closest('[data-ping]');
        if (boton) hacerPing(boton);
    });

    const sinOnu = () => {
        const ip = caja.dataset.ip;
        caja.innerHTML = `
            ${ip ? `<div class="mb-1"><i class="fas fa-network-wired text-muted me-2"></i>IP ${escapar(ip)}</div>` : ''}
            <div class="text-muted mb-2">No tiene ONU vinculada.</div>
            <div class="d-flex flex-wrap gap-2">
                <a href="/olt" class="btn btn-sm btn-outline-primary text-nowrap"><i class="fas fa-link me-1"></i>Ir a la OLT</a>
                ${ip ? botonPing : ''}
            </div>`;
    };

    const quitar = async () => {
        const { isConfirmed } = await Swal.fire({
            icon: 'question', title: '¿Quitar el vínculo?',
            text: 'La ONU sigue igual en la OLT, solo deja de estar unida a este cliente.',
            showCancelButton: true, confirmButtonText: 'Sí, quitar', cancelButtonText: 'Cancelar'
        });
        if (!isConfirmed) return;
        const r = await fetch(`/olt/clientes/${clienteId}/desvincular`, { method: 'POST', headers: { 'CSRF-Token': csrf } });
        const datos = await r.json().catch(() => ({}));
        if (!r.ok || !datos.success) return Swal.fire({ icon: 'error', title: 'No se pudo', text: datos.error || '' });
        sinOnu();
    };

    const mostrar = (onu) => {
        const [texto, clase] = ESTADOS[onu.estado] || ESTADOS.desconocido;
        caja.innerHTML = `
            <div class="d-flex justify-content-between align-items-start mb-1">
                <div><i class="fas fa-hdd text-muted me-2"></i><strong>ONU ${escapar(onu.pon)}:${escapar(onu.onuId)}</strong>
                    <span class="text-muted">${escapar(onu.modelo || '')}</span></div>
                <span class="badge ${clase}">${texto}</span>
            </div>
            <div class="mb-1"><i class="fas fa-network-wired text-muted me-2"></i>IP ${escapar(onu.ip || '—')}
                <span class="text-muted">(${escapar(MODOS[onu.metodo] || onu.metodo)})</span></div>
            <div class="mb-1"><i class="fas fa-signal text-muted me-2"></i>Señal
                <span class="${SENAL[onu.senal] || 'text-muted'}">${onu.rx !== null ? onu.rx.toFixed(2) + ' dBm' : '—'}</span>
                ${onu.encendida ? `<span class="text-muted">· encendida hace ${escapar(onu.encendida)}</span>` : ''}</div>
            <div class="text-muted font-monospace mb-2">${escapar(onu.sn)}</div>
            <div class="d-flex flex-wrap gap-2">
                ${botonPing}
                <button type="button" class="btn btn-sm btn-outline-secondary text-nowrap" id="btnQuitarOnu">Quitar vínculo</button>
            </div>`;
        document.getElementById('btnQuitarOnu').addEventListener('click', quitar);
    };

    fetch(`/olt/clientes/${clienteId}`, { headers: { Accept: 'application/json' } })
        .then((r) => r.json())
        .then((datos) => {
            if (!datos.success) {
                caja.innerHTML = `<span class="text-muted">${escapar(datos.error || 'No se pudo leer la OLT')}</span>`;
                return;
            }
            if (datos.onu) mostrar(datos.onu); else sinOnu();
        })
        .catch(() => { caja.innerHTML = '<span class="text-muted">No se pudo leer la OLT.</span>'; });
})();
