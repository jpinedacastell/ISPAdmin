-- Tabla outbox para MariaDB: los eventos se insertan en la misma transacción que el pago
CREATE TABLE IF NOT EXISTS eventos (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    tipo          VARCHAR(60)  NOT NULL,
    version       TINYINT      NOT NULL DEFAULT 1,
    datos         JSON         NOT NULL,
    estado        ENUM('pendiente', 'procesado', 'fallido') NOT NULL DEFAULT 'pendiente',
    intentos      TINYINT      NOT NULL DEFAULT 0,
    ultimo_error  VARCHAR(500) NULL,
    creado        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_eventos_estado (estado, id)   -- el worker siempre busca por estado
) ENGINE = InnoDB;

-- Qué suscriptor ya procesó cada evento, para no repetir en un reintento
CREATE TABLE IF NOT EXISTS eventos_procesados (
    evento_id   BIGINT      NOT NULL,
    suscriptor  VARCHAR(60) NOT NULL,
    procesado   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (evento_id, suscriptor),
    FOREIGN KEY (evento_id) REFERENCES eventos (id)
) ENGINE = InnoDB;

-- Consulta del worker. SKIP LOCKED deja que dos workers trabajen a la vez
-- sin tomar el mismo evento.
-- SELECT * FROM eventos
--  WHERE estado = 'pendiente'
--  ORDER BY id
--  LIMIT 20
--  FOR UPDATE SKIP LOCKED;
