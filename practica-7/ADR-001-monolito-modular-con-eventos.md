# ADR-001 · Monolito modular con eventos y cola outbox

- **Estado:** aceptado
- **Fecha:** 1 de diciembre de 2026
- **Autor:** jpinedacastell

## Contexto

ISPAdmin corre como un solo proceso Node.js con Express en un servidor, detrás de Nginx y Cloudflare, con MariaDB como base de datos. Lo usa un administrador y hoy maneja 24 clientes y unas 240 facturas.

Al registrar un pago el sistema necesita hacer más cosas que guardar el pago:

1. Enviar el recibo al cliente por WhatsApp.
2. Actualizar el resumen del dashboard.
3. Recalcular el riesgo de morosidad del cliente, que viene del proyecto de Ciencia de Datos.

Si todo eso se hace dentro de la misma petición, el administrador espera cerca de medio segundo por pago y, si WhatsApp no responde, la transacción se deshace y **el pago se pierde**. Además, cada tarea nueva obliga a modificar la función que registra pagos.

## Opciones evaluadas

| Opción | A favor | En contra |
|---|---|---|
| **Microservicios**: un servicio de pagos, otro de notificaciones y otro de riesgo | Cada parte se despliega y escala por separado | Para un equipo de una persona y un solo servidor son tres despliegues, red entre servicios, trazas distribuidas y consistencia eventual en todo. El costo es mayor que el problema |
| **Serverless**: funciones en la nube para el envío de recibos | No hay servidor que mantener para esa parte y se paga por uso | Agrega un proveedor nuevo, arranques en frío y otra forma de desplegar. Los datos siguen en MariaDB local, así que la función tendría que abrirse acceso a la base de datos |
| **Monolito modular con eventos** | Un solo despliegue. El pago publica un evento y cada tarea es un suscriptor independiente. La cola vive en la misma base de datos | La cola en MariaDB no es tan potente como RabbitMQ o Kafka. Hay que mantener un worker |

## Decisión

Se mantiene **un monolito**, pero organizado en módulos que se comunican con **eventos**:

- `registrarPago` guarda el pago, el movimiento y el evento `pago.registrado` **en la misma transacción**. Esto es el patrón *outbox*: o queda todo o no queda nada.
- Un **worker** en un proceso aparte lee la tabla `eventos` y entrega cada evento a sus suscriptores.
- Si un suscriptor falla, el evento se reintenta hasta 5 veces. La tabla `eventos_procesados` evita repetir a los suscriptores que ya funcionaron.
- Los datos que se leen mucho y cambian poco, como la configuración y el resumen del dashboard, se guardan en **caché** y se invalidan con el evento.

## Consecuencias

**Positivas**
- El pago responde en unos 11 ms en vez de 470 ms en la demo.
- Si WhatsApp se cae, el pago queda guardado y el recibo sale cuando vuelve.
- Agregar una tarea nueva después de un pago es agregar un suscriptor. `recalcularRiesgo` se agregó sin tocar `registrarPago`.
- La app web queda sin estado en memoria, porque las sesiones ya están en MariaDB. Se puede correr con PM2 en modo cluster con varias instancias.

**Negativas**
- El recibo ya no se envía en el mismo instante: puede tardar lo que tarde la siguiente vuelta del worker, configurado en 1 segundo.
- Hay que vigilar los eventos en estado `fallido`.
- El dashboard muestra el resumen guardado en caché hasta que llega el evento que lo invalida.

## Cuándo revisar esta decisión

- Si el volumen pasa de miles de eventos por minuto, cambiar la tabla `eventos` por un broker como RabbitMQ. El contrato de eventos en `eventos.js` no cambia.
- Si el envío de recibos necesita escalar aparte del resto, ese suscriptor es el primer candidato a separarse como servicio o función serverless, porque solo depende del evento.
