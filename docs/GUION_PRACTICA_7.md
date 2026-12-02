# Guion del video · Módulo 7: Arquitecturas web modernas y escalabilidad

**Duración:** unos 8 minutos. **Cámara encendida** todo el video.
**Qué tener abierto antes de grabar:** VS Code con la carpeta `practica-7/` y una terminal en la raíz del proyecto.

---

## 0. Presentación · 30 s

**Pantalla:** tu cara y el README de `practica-7/`.

> "Hola, soy Jorge. Mi proyecto es ISPAdmin, el sistema con el que administro un proveedor de internet: clientes, facturas, pagos y tickets. Mi código de verificación es LEARN-CAP-7AA6B634.
> En este video les muestro cómo apliqué el módulo 7 a un caso real del sistema: **registrar el pago de una factura**. Les voy a enseñar cómo estaba antes, cómo quedó después y por qué tomé cada decisión."

---

## 1. Anatomía de una app web moderna · 1 min

**Pantalla:** `practica-7/README.md`, sección 1, el diagrama.

> "Primero, cómo está armada la app. Cuando el administrador abre el sistema, la petición pasa por estas capas:"

Señala cada caja del diagrama mientras hablas:

1. **Cloudflare:** "Es el borde. Me da HTTPS y caché para lo estático."
2. **Nginx:** "Es el proxy inverso. Recibe el tráfico y lo pasa a la app en el puerto 4003, así la app nunca queda expuesta a internet."
3. **App Express con PM2:** "Aquí está la lógica: rutas, servicios y repositorios."
4. **MariaDB:** "Guarda los datos y también las sesiones. Esto es importante y lo retomo en escalabilidad."
5. **Worker:** "Es la pieza nueva de esta práctica: un proceso aparte que hace el trabajo lento."

---

## 2. El problema: cómo estaba antes · 1 min 30 s

**Pantalla:** `practica-7/antes/registrarPago.js`

> "Al registrar un pago el sistema necesita tres cosas además de guardarlo: mandar el recibo por WhatsApp, actualizar el dashboard y, ahora, calcular el riesgo de morosidad del cliente. Antes todo pasaba en la misma petición."

| Línea | Qué decir |
|---|---|
| 7 | "Todo está dentro de una sola transacción." |
| 14 | "En cada pago se vuelve a leer la configuración de la base de datos." |
| 22 | "Aquí está el problema principal: **el administrador espera a que WhatsApp conteste**. Y si WhatsApp falla, la transacción se deshace y **el pago se pierde**, aunque el cliente sí pagó." |
| 25 | "Y encima espera a que se recalcule el dashboard, que es una consulta pesada." |

> "Además, cada tarea nueva obliga a modificar esta función. Está acoplada a todo."

---

## 3. Monolito, microservicios o serverless · 1 min 30 s

**Pantalla:** `practica-7/ADR-001-monolito-modular-con-eventos.md`, tabla de opciones.

> "Para resolverlo escribí mi primer ADR, un registro de decisión de arquitectura. Evalué tres opciones sin casarme con ninguna:"

- **Microservicios:** "Un servicio de pagos, otro de notificaciones y otro de riesgo. Suena moderno, pero soy una persona con un servidor y 24 clientes. Serían tres despliegues, comunicación por red y fallas distribuidas. Es más caro que el problema."
- **Serverless:** "Una función en la nube para los recibos. No mantengo servidor, pero agrego un proveedor, arranques en frío y la función tendría que entrar a mi base de datos local."
- **Monolito modular con eventos:** "Un solo despliegue, pero por dentro las partes no se llaman entre sí: se avisan con eventos. **Esta fue la decisión.**"

> "La idea del módulo es 'sin fanatismo': elegí según mi tamaño real. Y en la parte final del ADR dejé escrito **cuándo cambiaría de opinión**: si llego a miles de eventos por minuto, o si los recibos necesitan escalar aparte."

---

## 4. Event-driven: desacoplar en el tiempo · 2 min

**Pantalla:** `practica-7/despues/registrarPago.js`

> "Así quedó el pago:"

| Línea | Qué decir |
|---|---|
| 8 | "Sigue siendo una transacción, pero ahora solo guarda el pago y el movimiento." |
| 18 | "En vez de llamar a WhatsApp, **publica un evento**: 'se registró un pago'. Y lo guarda **en la misma transacción**. Eso se llama patrón *outbox*: o queda el pago con su evento, o no queda nada. Nunca un pago sin aviso, ni un aviso sin pago." |

**Pantalla:** `practica-7/despues/colaEventos.js`

| Línea | Qué decir |
|---|---|
| 9 | "Publicar es solo insertar en la tabla `eventos`." |
| 19 | "El worker entrega el evento a cada suscriptor. Si es un reintento, se salta a los que ya funcionaron, así no se manda el recibo dos veces ni se repite el cálculo." |
| 43 | "Si algo falla 5 veces, el evento queda como fallido para revisarlo, en vez de reintentar para siempre." |

**Pantalla:** `practica-7/despues/worker.js`

| Línea | Qué decir |
|---|---|
| 13 a 16 | "Estos son los suscriptores del pago. Este de aquí, `recalcularRiesgo`, **lo agregué después sin tocar el código del pago**. Esa es la ventaja de desacoplar. Usa la misma regla que encontré en mi proyecto de Ciencia de Datos: el cliente que se atrasó en más de 2 de cada 3 facturas casi siempre vuelve a atrasarse." |

> "Esto es 'desacoplar en el tiempo': el pago pasa **ahora**, el recibo sale **un momento después**, y si WhatsApp está caído sale **cuando vuelva**."

---

## 5. Escalabilidad: las palancas clásicas · 1 min 30 s

> "Apliqué cuatro palancas."

1. **Caché.** Pantalla: `practica-7/despues/cacheConTTL.js`, línea 10.
   > "Si el dato no ha vencido, lo devuelvo de memoria sin ir a la base de datos. Y en `suscriptores/actualizarResumen.js`, línea 7, cuando llega un pago, invalido la caché del dashboard. Así no muestro datos viejos."
2. **Trabajo asíncrono.** "Es el worker que acabamos de ver: lo lento sale de la petición."
3. **Más instancias.** Pantalla: `practica-7/ecosystem.config.js`.
   > "Como las sesiones están en MariaDB y no en la memoria del proceso, puedo correr la app en modo cluster con dos instancias. Cualquiera de las dos atiende a cualquier usuario. El worker va aparte, con una sola instancia."
4. **Base de datos.** Pantalla: `practica-7/sql/001_eventos.sql`.
   > "La tabla de eventos tiene un índice por estado, porque el worker siempre busca 'pendientes'. Y la consulta usa `FOR UPDATE SKIP LOCKED`, para que si un día corro dos workers, no tomen el mismo evento."

---

## 6. Demo: la prueba con números · 1 min 30 s

**Pantalla:** terminal.

```bash
node practica-7/demo.js
```

Lee los resultados en voz alta:

1. **Tiempo:** "Antes, cada pago tardaba unos 470 milisegundos. Después tarda unos 11. El administrador ya no espera a WhatsApp."
2. **WhatsApp caído:** "Antes: error y la factura queda pendiente, **el pago se perdió**. Después: la factura queda pagada, el evento queda pendiente con su error, y cuando WhatsApp vuelve, el recibo sale una sola vez."
3. **Caché:** "Abrir el dashboard 20 veces sin caché son 20 consultas pesadas. Con caché son 2, y aun así muestra el pago nuevo."
4. **Riesgo:** "El suscriptor nuevo calculó que este cliente tiene riesgo alto."

```bash
npm run test:practica7
```

> "Y tengo 11 pruebas automáticas que verifican todo esto, incluido que un pago fallido no deje eventos sueltos y que un reintento no repita trabajo. Para estar seguro de que las pruebas sirven, quité a propósito el control de reintentos y la prueba falló."

---

## 7. Cierre · 30 s

> "En resumen:
> - La **anatomía**: borde, proxy, app, datos y un worker.
> - Me quedé con un **monolito modular** y lo justifiqué en un ADR.
> - Con **eventos y una cola outbox** el pago ya no depende de WhatsApp.
> - Y con **caché, trabajo asíncrono, más instancias e índices** el sistema puede crecer.
>
> Lo más importante que aprendí es que la arquitectura no se elige por moda. Se elige por el problema real y se deja escrito cuándo cambiarla. Gracias."

---

## Si el ingeniero pregunta

| Pregunta | Respuesta corta |
|---|---|
| ¿Por qué no RabbitMQ o Kafka? | "Con mi volumen, una tabla en MariaDB alcanza y no agrega otro servicio que mantener. El contrato de eventos no cambia si un día migro." |
| ¿Qué pasa si el worker se cae? | "Los eventos se quedan en la tabla como pendientes. Cuando el worker vuelve, los procesa. No se pierde nada." |
| ¿Y si se procesa dos veces el mismo evento? | "La tabla `eventos_procesados` guarda qué suscriptor ya lo hizo, y en el reintento se lo salta." |
| ¿Por qué la caché no muestra datos viejos? | "Porque además del tiempo de vencimiento, el evento del pago la invalida." |
| ¿Ya está en producción? | "La práctica está probada con su demo y sus pruebas. Para producción falta crear las tablas, mover el worker a `src/worker.js` y cambiar PM2. Está anotado al final del README." |
