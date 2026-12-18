// Ubicación del cliente en su ficha: mapa pequeño y ventana para marcarla.
(() => {
    const contenedor = document.getElementById('ubicacion');
    const modalEl = document.getElementById('modalUbicacion');
    if (!contenedor || !modalEl || typeof L === 'undefined') return;

    // Cofradía, Cortés, si el cliente todavía no tiene ubicación
    const CENTRO = [15.4153, -88.1525];
    const CAPA = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    const ATRIBUCION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

    const clienteId = contenedor.dataset.clienteId;
    const guardada = contenedor.dataset.latitud
        ? [Number(contenedor.dataset.latitud), Number(contenedor.dataset.longitud)]
        : null;

    const miniMapa = document.getElementById('miniMapaCliente');
    if (miniMapa && guardada) {
        const mapa = L.map(miniMapa, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, attributionControl: false })
            .setView(guardada, 16);
        L.tileLayer(CAPA, { maxZoom: 19 }).addTo(mapa);
        L.marker(guardada).addTo(mapa);
    }

    // El modal se mueve al body para que no lo tape el contenedor de la tarjeta
    document.body.appendChild(modalEl);
    const modal = new bootstrap.Modal(modalEl);
    const texto = document.getElementById('textoUbicacion');
    const btnGuardar = document.getElementById('btnGuardarUbicacion');
    let mapa = null;
    let marcador = null;

    const mostrarPunto = (latlng, detalle = '') => {
        const { lat, lng } = L.latLng(latlng);
        texto.textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}${detalle}`;
        btnGuardar.disabled = false;
    };

    const ponerMarcador = (latlng, detalle) => {
        if (marcador) {
            marcador.setLatLng(latlng);
        } else {
            marcador = L.marker(latlng, { draggable: true }).addTo(mapa);
            marcador.on('dragend', () => mostrarPunto(marcador.getLatLng()));
        }
        mostrarPunto(latlng, detalle);
    };

    modalEl.addEventListener('shown.bs.modal', () => {
        if (!mapa) {
            mapa = L.map('mapaUbicacion').setView(guardada || CENTRO, guardada ? 17 : 14);
            L.tileLayer(CAPA, { maxZoom: 19, attribution: ATRIBUCION }).addTo(mapa);
            mapa.on('click', (e) => ponerMarcador(e.latlng));
            if (guardada) ponerMarcador(guardada);
            else texto.textContent = 'Todavía no tiene ubicación.';
        }
        mapa.invalidateSize();
    });

    document.getElementById('btnMarcarUbicacion').addEventListener('click', () => modal.show());

    document.getElementById('btnUsarGps').addEventListener('click', (evento) => {
        const boton = evento.currentTarget;
        if (!navigator.geolocation) {
            texto.textContent = 'Este navegador no permite usar el GPS.';
            return;
        }
        boton.disabled = true;
        texto.textContent = 'Buscando su ubicación...';
        navigator.geolocation.getCurrentPosition((posicion) => {
            boton.disabled = false;
            const punto = [posicion.coords.latitude, posicion.coords.longitude];
            mapa.setView(punto, 18);
            ponerMarcador(punto, ` (precisión de unos ${Math.round(posicion.coords.accuracy)} m)`);
        }, (error) => {
            boton.disabled = false;
            texto.textContent = error.code === error.PERMISSION_DENIED
                ? 'No se dio permiso para usar la ubicación.'
                : 'No se pudo obtener la ubicación. Marque el punto en el mapa.';
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });

    const enviar = async (latitud, longitud) => {
        const respuesta = await fetch(`/mapa/clientes/${clienteId}/ubicacion`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'CSRF-Token': document.querySelector('meta[name="csrf-token"]').content
            },
            body: JSON.stringify({ latitud, longitud })
        });
        const resultado = await respuesta.json();
        if (!respuesta.ok || !resultado.success) throw new Error(resultado.error || 'No se pudo guardar');
    };

    const guardarY = async (latitud, longitud, mensaje) => {
        try {
            await enviar(latitud, longitud);
            modal.hide();
            await Swal.fire({ icon: 'success', title: mensaje, timer: 1200, showConfirmButton: false });
            location.hash = 'ubicacion';
            location.reload();
        } catch (error) {
            Swal.fire({ icon: 'error', title: 'Error', text: error.message });
        }
    };

    btnGuardar.addEventListener('click', () => {
        if (!marcador) return;
        const { lat, lng } = marcador.getLatLng();
        guardarY(lat, lng, 'Ubicación guardada');
    });

    document.getElementById('btnQuitarUbicacion')?.addEventListener('click', () => guardarY('', '', 'Ubicación quitada'));

    if (location.hash === '#ubicacion' && !guardada) modal.show();
})();
