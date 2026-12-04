// @ts-check

class SaludRepository {
    /** @param {import('mysql2/promise').Pool} pool */
    constructor(pool) {
        this.pool = pool;
    }

    /** Hace una consulta mínima para saber si la base de datos responde. */
    async ping() {
        await this.pool.query('SELECT 1');
    }
}

module.exports = { SaludRepository };
