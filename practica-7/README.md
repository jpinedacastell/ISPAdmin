# Práctica 7 · Arquitecturas web modernas y escalabilidad

Caso real de ISPAdmin: **registrar el pago de una factura**. La carpeta tiene la versión anterior, la nueva, una demo que las compara y pruebas automáticas.

**Código de verificación:** `LEARN-CAP-7AA6B634`

## Cómo correrlo

```bash
node practica-7/demo.js          # compara antes y después con los mismos datos
node --test practica-7/tests/    # 11 pruebas
```

No necesita base de datos: usa una base en memoria con transacciones y retardos parecidos a los de MariaDB (`compartido/`).

## 1. Anatomía de la app

```mermaid
flowchart LR
    nav["Navegador<br/>EJS + Bootstrap"] -->|HTTPS| cf["Cloudflare<br/>DNS · TLS · caché"]
    cf --> nginx["Nginx<br/>proxy inverso"]
    nginx -->|":4003"| app["App Express<br/>PM2 · 2 instancias"]
    app -->|SQL| db[("MariaDB<br/>datos · sesiones · eventos")]
    worker["Worker<br/>proceso aparte"] -->|lee la cola| db
    worker --> wa["WhatsApp"]
```

- **Borde:** Cloudflare da HTTPS y caché para lo estático.
- **Proxy:** Nginx recibe el tráfico y lo pasa a la app en `127.0.0.1:4003`.
- **App:** Express con rutas, servicios y repositorios.
- **Datos:** MariaDB guarda también las sesiones, por eso la app no tiene estado en memoria.
- **Trabajo en segundo plano:** el worker procesa la cola de eventos.

## 2. Mapa de los temas

| Tema del módulo | Dónde está |
|---|---|
| Monolito, microservicios, serverless | [`docs/adr/ADR-001-monolito-modular-con-eventos.md`](../docs/adr/ADR-001-monolito-modular-con-eventos.md) |
| Event-driven y mensajería | [`despues/eventos.js`](despues/eventos.js), [`despues/colaEventos.js`](despues/colaEventos.js), [`despues/worker.js`](despues/worker.js), [`despues/suscriptores/`](despues/suscriptores/), [`sql/001_eventos.sql`](sql/001_eventos.sql) |
| Escalabilidad: caché | [`despues/cacheConTTL.js`](despues/cacheConTTL.js) |
| Escalabilidad: trabajo asíncrono | El worker y la cola |
| Escalabilidad: más instancias | [`ecosystem.config.js`](ecosystem.config.js) |
| Escalabilidad: base de datos | Índice `idx_eventos_estado` y `FOR UPDATE SKIP LOCKED` en [`sql/001_eventos.sql`](sql/001_eventos.sql) |

## 3. Antes y después

| | Antes ([`antes/registrarPago.js`](antes/registrarPago.js)) | Después ([`despues/registrarPago.js`](despues/registrarPago.js)) |
|---|---|---|
| Qué hace la petición | Guarda el pago, envía WhatsApp y recalcula el dashboard | Guarda el pago, el movimiento y el evento |
| Tiempo por pago en la demo | ~470 ms | ~11 ms |
| Si WhatsApp se cae | Error y **el pago se pierde** | El pago queda; el recibo se reintenta |
| Dashboard abierto 20 veces | 20 consultas pesadas | 2 consultas |
| Agregar una tarea nueva | Modificar `registrarPago` | Agregar un suscriptor |

## Estado

La práctica muestra el diseño con código que se puede probar. Para llevarlo a producción falta crear las tablas de `sql/001_eventos.sql`, pasar el worker a `src/worker.js` y cambiar PM2 a la configuración de `ecosystem.config.js`.
