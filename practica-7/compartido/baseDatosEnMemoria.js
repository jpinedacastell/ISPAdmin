// Base de datos en memoria para la práctica: tablas, transacciones con rollback
// y retardos parecidos a los de MariaDB para poder medir tiempos sin tocar producción.

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const copiar = (obj) => JSON.parse(JSON.stringify(obj));

class BaseDatosEnMemoria {
    constructor({ tablas = {}, retardos = {} } = {}) {
        this.tablas = { facturas: [], clientes: [], movimientos: [], eventos: [], eventos_procesados: [], riesgo_clientes: [], ...copiar(tablas) };
        this.retardos = { consulta: 5, resumen: 150, ...retardos };
        this.consultas = 0;
        this.siguienteId = 1000;
    }

    async consultar(ms = this.retardos.consulta) {
        this.consultas++;
        await esperar(ms);
    }

    // Todo lo que se haga dentro de `trabajo` se confirma junto o se deshace junto
    async transaccion(trabajo) {
        const respaldo = copiar(this.tablas);
        try {
            return await trabajo(this.#operaciones());
        } catch (error) {
            this.tablas = respaldo;
            throw error;
        }
    }

    #operaciones() {
        return {
            buscar: (tabla, id) => this.tablas[tabla].find((f) => f.id === id),
            filtrar: (tabla, condicion) => this.tablas[tabla].filter(condicion),
            insertar: (tabla, fila) => {
                const nueva = { id: this.siguienteId++, ...fila };
                this.tablas[tabla].push(nueva);
                return nueva;
            },
            actualizar: (tabla, id, cambios) => Object.assign(this.tablas[tabla].find((f) => f.id === id), cambios)
        };
    }

    async leerConfiguracion() {
        await this.consultar();
        return { nombreSistema: 'ISPAdmin', moneda: 'L' };
    }

    // Consulta pesada del dashboard: suma de ingresos y facturas pendientes
    async calcularResumen() {
        await this.consultar(this.retardos.resumen);
        const ingresos = this.tablas.movimientos.reduce((s, m) => s + m.monto, 0);
        const pendientes = this.tablas.facturas.filter((f) => f.estado === 'pendiente').length;
        return { ingresos, pendientes };
    }
}

module.exports = { BaseDatosEnMemoria, esperar };
