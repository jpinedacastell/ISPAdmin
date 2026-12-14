// Datos ficticios para la cuenta demo. Las fechas se calculan a partir de hoy
// para que siempre haya facturas del mes, atrasos y movimientos recientes.

const PLANES = [
    { id: 1, nombre: 'Básico 15MB', mbps: 15, precio: 500 },
    { id: 2, nombre: 'Estándar 30MB', mbps: 30, precio: 675 },
    { id: 3, nombre: 'Premium 50MB', mbps: 50, precio: 1000 }
];

const IMPAGA = null;

// pagos: días entre el vencimiento y el pago de cada factura, de la más antigua
// a la del mes pasado. La factura del mes actual se agrega aparte, pendiente.
const CLIENTES = [
    { nombre: 'Andrea', apellido: 'Valle', plan: 2, pagos: [-3, -2, -4, 0, -1, -2], pagoMesActual: true },
    { nombre: 'Bruno', apellido: 'Paredes', plan: 1, pagos: [0, 2, -1, 1, 0, 3] },
    { nombre: 'Camila', apellido: 'Robles', plan: 3, pagos: [-5, -3, -2, -4, -1, -3], pagoMesActual: true },
    { nombre: 'Diego', apellido: 'Salvatierra', plan: 1, pagos: [35, 48, IMPAGA, IMPAGA, IMPAGA, IMPAGA] },
    { nombre: 'Elena', apellido: 'Montes', plan: 2, pagos: [4, 6, 3, 8, 5, 2] },
    { nombre: 'Fabio', apellido: 'Cisneros', plan: 1, pagos: [40, IMPAGA, IMPAGA, IMPAGA, IMPAGA, IMPAGA], suspendido: true },
    { nombre: 'Gloria', apellido: 'Arenales', plan: 2, pagos: [1, 0, 2, -1], pagoMesActual: true },
    { nombre: 'Héctor', apellido: 'Bosque', plan: 1, pagos: [12, 33, 20, 36, IMPAGA, IMPAGA] },
    { nombre: 'Irene', apellido: 'Lagos', plan: 3, pagos: [0, -2, 1, 0, -1, 0] },
    { nombre: 'Julio', apellido: 'Serrano', plan: 1, pagos: [10, 15, 9, 18, 12, IMPAGA] },
    { nombre: 'Karla', apellido: 'Riveros', plan: 2, pagos: [2, 1] },
    { nombre: 'Leonel', apellido: 'Prado', plan: 1, pagos: [] }
];

const TICKETS = [
    { cliente: 5, asunto: 'Internet lento por las noches', descripcion: 'La velocidad baja después de las 7 p. m.', estado: 'en_proceso', prioridad: 'media', dias: 3 },
    { cliente: 9, asunto: 'Cambio de router', descripcion: 'El router se reinicia solo varias veces al día.', estado: 'pendiente', prioridad: 'alta', dias: 1 },
    { cliente: 2, asunto: 'Cable dañado', descripcion: 'Se cortó el cable de la entrada de la casa.', estado: 'resuelto', prioridad: 'alta', dias: 20 }
];

const iso = (fecha) => fecha.toISOString().slice(0, 10);
const enUTC = (anio, mes, dia) => new Date(Date.UTC(anio, mes, dia));
const sumarDias = (fecha, dias) => new Date(fecha.getTime() + dias * 24 * 60 * 60 * 1000);
const menor = (a, b) => (a < b ? a : b);

/** @param {Date} [ahora] */
function generarDatosDemo(ahora = new Date()) {
    const hoy = enUTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate());
    const primerDia = (mesesAtras) => enUTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - mesesAtras, 1);

    const clientes = CLIENTES.map((c, i) => {
        const id = i + 1;
        return {
            id,
            dni: String(id).padStart(13, '0'),
            nombre: c.nombre,
            apellido: c.apellido,
            email: `cliente${id}@ejemplo.com`,
            telefono: `0000-${String(id).padStart(4, '0')}`,
            direccion: `Calle de ejemplo, casa ${id}`,
            plan: c.plan,
            activo: !c.suspendido,
            alta: iso(primerDia(c.pagos.length))
        };
    });

    const facturas = [];
    CLIENTES.forEach((c, i) => {
        const precio = PLANES.find((p) => p.id === c.plan).precio;
        const agregar = (mesesAtras, calcularPago) => {
            const mes = primerDia(mesesAtras);
            const emision = menor(sumarDias(mes, 1), hoy);
            const vencimiento = sumarDias(emision, 15);
            const pago = calcularPago(emision, vencimiento);
            facturas.push({
                id: facturas.length + 1,
                cliente: i + 1,
                plan: c.plan,
                numero: `DEMO-${String(facturas.length + 1).padStart(8, '0')}`,
                emision: iso(emision),
                vencimiento: iso(vencimiento),
                mes: iso(mes),
                monto: precio,
                pago: pago && pago <= hoy ? iso(pago) : null
            });
        };
        c.pagos.forEach((dias, n) => {
            agregar(c.pagos.length - n, (_, vence) => (dias === IMPAGA ? null : sumarDias(vence, dias)));
        });
        // Un cliente suspendido no recibe factura nueva
        if (!c.suspendido) agregar(0, (emision) => (c.pagoMesActual ? menor(sumarDias(emision, 3), hoy) : null));
    });

    const gastos = [
        { descripcion: 'Enlace de internet mayorista', monto: 2500, categoria: 'Servicios', fecha: iso(primerDia(0)) },
        { descripcion: 'Combustible para instalaciones', monto: 450, categoria: 'Transporte', fecha: iso(hoy) },
        { descripcion: 'Enlace de internet mayorista', monto: 2500, categoria: 'Servicios', fecha: iso(primerDia(1)) }
    ];

    const tickets = TICKETS.map(({ dias, ...t }, i) => ({ id: i + 1, ...t, fecha: iso(sumarDias(hoy, -dias)) }));

    return { planes: PLANES, clientes, facturas, gastos, tickets, hoy: iso(hoy) };
}

module.exports = { generarDatosDemo };
