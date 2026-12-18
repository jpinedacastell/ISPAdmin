const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    LIMITES, normalizarGeneral, validarGeneral, normalizarEmpresa, validarEmpresa,
    normalizarFacturacion, validarFacturacion
} = require('../../src/domain/configuracion/configuracionSistema');

const largo = (n) => 'a'.repeat(n);

describe('configuración general', () => {
    it('recorta el nombre del sistema y lo acepta', () => {
        const d = normalizarGeneral({ nombre_sistema: '  Conetxa  ' });
        assert.equal(d.nombreSistema, 'Conetxa');
        assert.equal(validarGeneral(d), null);
    });

    it('rechaza nombre vacío o demasiado largo', () => {
        assert.match(validarGeneral(normalizarGeneral({})), /obligatorio/);
        assert.match(validarGeneral({ nombreSistema: largo(LIMITES.NOMBRE_SISTEMA_MAX + 1) }), /máximo/);
    });
});

describe('datos de la empresa', () => {
    const base = () => normalizarEmpresa({
        empresa_nombre: 'Conetxa', empresa_rtn: '08011999123456', empresa_telefono: '8780-3554',
        empresa_direccion: 'Cofradía', empresa_email: ' INFO@Conetxahn.com '
    });

    it('normaliza el email y acepta datos válidos', () => {
        assert.equal(base().email, 'info@conetxahn.com');
        assert.equal(validarEmpresa(base()), null);
    });

    const casos = [
        ['nombre vacío', { nombre: '' }, /obligatorio/],
        ['nombre largo', { nombre: largo(LIMITES.EMPRESA_NOMBRE_MAX + 1) }, /nombre de la empresa es demasiado largo/],
        ['RTN largo', { rtn: largo(LIMITES.RTN_MAX + 1) }, /RTN/],
        ['teléfono largo', { telefono: largo(LIMITES.TELEFONO_MAX + 1) }, /teléfono/],
        ['dirección larga', { direccion: largo(LIMITES.DIRECCION_MAX + 1) }, /dirección/],
        ['email largo', { email: `${largo(LIMITES.EMAIL_MAX)}@x.com` }, /email es demasiado largo/],
        ['email inválido', { email: 'info@' }, /no es válido/]
    ];
    for (const [nombre, cambio, esperado] of casos) {
        it(`rechaza ${nombre}`, () => {
            assert.match(validarEmpresa({ ...base(), ...cambio }), esperado);
        });
    }

    it('el email de la empresa es opcional', () => {
        assert.equal(validarEmpresa({ ...base(), email: '' }), null);
    });
});

describe('configuración de facturación', () => {
    const base = () => normalizarFacturacion({ dia_generacion: '5', dias_vencimiento: '10', dias_gracia_corte: '5', prefijo_factura: 'FAC-' });

    it('convierte los días a enteros y conserva el prefijo tal cual', () => {
        const d = normalizarFacturacion({ dia_generacion: '5', dias_vencimiento: '10', dias_gracia_corte: '3', prefijo_factura: 'Recibo - ' });
        assert.deepEqual(d, { diaGeneracion: 5, diasVencimiento: 10, diasGraciaCorte: 3, prefijoFactura: 'Recibo - ' });
        assert.equal(validarFacturacion(base()), null);
    });

    it('el día de generación va de 1 a 28', () => {
        assert.match(validarFacturacion({ ...base(), diaGeneracion: 29 }), /día de generación/);
        assert.match(validarFacturacion({ ...base(), diaGeneracion: Number.NaN }), /día de generación/);
    });

    it('los días de vencimiento van de 1 a 90', () => {
        assert.match(validarFacturacion({ ...base(), diasVencimiento: 0 }), /vencimiento/);
    });

    it('los días de gracia para el corte van de 0 a 60', () => {
        assert.equal(validarFacturacion({ ...base(), diasGraciaCorte: 0 }), null);
        assert.match(validarFacturacion({ ...base(), diasGraciaCorte: 61 }), /gracia/);
        assert.match(validarFacturacion({ ...base(), diasGraciaCorte: Number.NaN }), /gracia/);
    });

    it('el prefijo es obligatorio y tiene un máximo', () => {
        assert.match(validarFacturacion({ ...base(), prefijoFactura: '   ' }), /obligatorio/);
        assert.match(validarFacturacion({ ...base(), prefijoFactura: largo(LIMITES.PREFIJO_MAX + 1) }), /máximo/);
        assert.equal(normalizarFacturacion({}).prefijoFactura, '');
    });
});
