# ADR-002 · Autenticación con sesiones del servidor guardadas en MariaDB

- **Estado:** aceptado
- **Fecha:** 3 de diciembre de 2026
- **Autor:** jpinedacastell

## Contexto

ISPAdmin lo usa un administrador desde el navegador. Todas las páginas se generan en el servidor con EJS y los formularios están protegidos con CSRF. No hay app móvil ni otros sistemas que consuman una API.

Hacía falta decidir dónde guardar quién inició sesión:

1. Si la sesión vive en la memoria del proceso Node, cada `pm2 restart` cierra la sesión del administrador, y eso pasa en cada actualización. Además, no se podría correr más de una instancia, porque una instancia no ve las sesiones de la otra.
2. El sistema maneja datos de clientes y dinero, así que tiene que ser posible cerrar una sesión de inmediato, por ejemplo si alguien deja la computadora abierta.

## Opciones evaluadas

| Opción | A favor | En contra |
|---|---|---|
| **Sesión en memoria**, la opción por defecto de express-session | No necesita nada más | Se pierde con cada reinicio y no funciona con varias instancias |
| **JWT guardado en el navegador** | El servidor no guarda nada y sirve para APIs o apps móviles | Un token no se puede anular antes de que venza sin agregar una lista negra. Guardarlo en localStorage lo expone a XSS. En una app con vistas EJS y CSRF agrega complejidad sin ganar nada |
| **Redis como almacén de sesiones** | Muy rápido | Es otro servicio que instalar, respaldar y vigilar en el servidor |
| **Sesión del servidor guardada en MariaDB** | Usa la base de datos que ya existe. Sobrevive a los reinicios y la comparten todas las instancias | Cada petición hace una consulta más a la base de datos |

## Decisión

Usar **sesiones del servidor con express-session, guardadas en la tabla `sessions` de MariaDB** mediante `express-mysql-session`, configurado en `src/app.js`:

- La cookie solo lleva el identificador de la sesión. Es `httpOnly`, `sameSite: lax` y `secure` en producción.
- La sesión dura 24 horas y las vencidas se borran cada 15 minutos.
- El middleware `verifyToken` de `src/middleware/auth.js` revisa `req.session.user`. Si no hay sesión, devuelve 401 a las peticiones AJAX o redirige al login.

## Consecuencias

**Positivas**
- Actualizar y reiniciar la app ya no cierra la sesión del administrador.
- La app no guarda estado en memoria, así que se puede correr en modo cluster con varias instancias, como propone el ADR-001.
- Para cerrar una sesión basta con borrar su fila en `sessions`.
- La cookie no contiene datos del usuario, solo un identificador.

**Negativas**
- Cada petición autenticada hace una consulta extra a MariaDB. Con un solo administrador no se nota; si llegaran a ser muchos usuarios, esta tabla sería la primera candidata a pasar a Redis.
- Si la base de datos se cae, tampoco se puede iniciar sesión. Pero sin base de datos el sistema igual no sirve.

**Pendientes que salieron al escribir este ADR**
- `src/app.js` usa la clave `'tu_secreto_aqui'` si no existe `SESSION_SECRET`. En producción la variable sí está definida, pero ese valor por defecto se debe quitar para que la app no arranque sin una clave real.
- `jsonwebtoken` sigue importado en el middleware y en el controlador de login aunque ya no se usa para autenticar, y el middleware todavía se llama `verifyToken`. Se debe limpiar en un refactor aparte.

## Cuándo revisar esta decisión

Si ISPAdmin necesita una app móvil o una API para otros sistemas. En ese caso convendría usar tokens para esa API y mantener las sesiones para el panel web.
