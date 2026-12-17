// Registro de pagos de facturas con comprobante de transferencia opcional.
// Lo usan la vista de la factura, la ficha del cliente y la lista de facturas.
(function () {
    const FORMATOS = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    const TAMANO_MAX_MB = 5;

    // Campo para adjuntar el comprobante; se muestra solo si el pago no es en efectivo
    function htmlCampoComprobante() {
        return `
            <div class="mb-3 text-start d-none" id="grupoComprobantePago">
                <label class="form-label" for="comprobantePago">Comprobante de transferencia <span class="text-muted">(opcional)</span></label>
                <input id="comprobantePago" type="file" class="form-control" accept="image/png,image/jpeg,image/webp,application/pdf">
                <div class="form-text">Foto o PDF de hasta ${TAMANO_MAX_MB} MB.</div>
            </div>`;
    }

    function activarCampoComprobante(selectMetodo) {
        if (!selectMetodo) return;
        // El campo se busca en cada cambio porque la lista de facturas lo vuelve a crear al abrir el modal
        const actualizar = () => {
            const grupo = document.getElementById('grupoComprobantePago');
            if (!grupo) return;
            const esEfectivo = !selectMetodo.value || selectMetodo.value.toLowerCase() === 'efectivo';
            grupo.classList.toggle('d-none', esEfectivo);
            if (esEfectivo) document.getElementById('comprobantePago').value = '';
        };
        // La lista de facturas reutiliza el mismo select; el evento se agrega una sola vez
        if (!selectMetodo.dataset.comprobanteActivo) {
            selectMetodo.addEventListener('change', actualizar);
            selectMetodo.dataset.comprobanteActivo = '1';
        }
        actualizar();
    }

    /** @returns {string | null} mensaje de error, o null si el archivo sirve */
    function validarComprobante(archivo) {
        if (!archivo) return null;
        if (!FORMATOS.includes(archivo.type)) return 'El comprobante debe ser una foto (PNG, JPG o WEBP) o un PDF.';
        if (archivo.size > TAMANO_MAX_MB * 1024 * 1024) return `El comprobante no puede pesar más de ${TAMANO_MAX_MB} MB.`;
        return null;
    }

    function comprobanteSeleccionado() {
        const campo = document.getElementById('comprobantePago');
        return campo && campo.files && campo.files[0] ? campo.files[0] : null;
    }

    async function enviarPagoFactura(facturaId, { metodo_pago, monto_recibido, comprobante }, csrfToken) {
        const datos = new FormData();
        datos.append('metodo_pago', metodo_pago);
        datos.append('monto_recibido', monto_recibido);
        if (comprobante) datos.append('comprobante', comprobante);

        const respuesta = await fetch(`/facturacion/${facturaId}/pago`, {
            method: 'POST',
            headers: { 'CSRF-Token': csrfToken },
            body: datos
        });
        const resultado = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok || !resultado.success) {
            throw new Error(resultado.error || 'No se pudo registrar el pago');
        }
        return resultado;
    }

    window.PagoFactura = { htmlCampoComprobante, activarCampoComprobante, validarComprobante, comprobanteSeleccionado, enviarPagoFactura };
})();
