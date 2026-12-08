# Práctica 8 · Pipeline verde + URL viva

**Código de verificación:** `LEARN-CAP-7AA6B634`

## URL pública

**https://ispadmin.conetxahn.com**

- Responde por HTTPS. Cloudflare da el certificado y Nginx pasa el tráfico a la app, que corre con PM2.
- `/api/health` devuelve el estado de la app y de la base de datos:

```json
{"status":"ok","servicio":"ispadmin","baseDatos":"ok","latenciaMs":19}
```

![Pantalla de inicio de sesión en la URL pública](img/url-publica.jpg)

## Run en verde

Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

Run [#4 del CI](https://github.com/jpinedacastell/ISPAdmin/actions/runs/47572522668), hecho en `main` después de unir el PR #28: **Success** en 16 s.

![Run del CI en verde en GitHub Actions](img/run-verde.png)

## Qué corre el pipeline

Se ejecuta en cada push a `main` y en cada pull request hacia `main`.

| Paso | Qué hace |
|---|---|
| Descargar el código | `actions/checkout@v4` |
| Instalar Node.js 20 | `actions/setup-node@v4` con caché de npm |
| Instalar dependencias | `npm ci`, que respeta exactamente el `package-lock.json` |
| Pruebas unitarias | `c8 --check-coverage --lines 60 node --test tests/unit/`: si la cobertura de líneas baja de 60 %, el paso falla |
| Pruebas de la práctica 5 | `npm run test:practica5` |
| Pruebas de la práctica 7 | `npm run test:practica7` |
| Guardar el reporte | sube `lcov.info` y `coverage-summary.json` como artefacto, aunque algo haya fallado |

Además, `concurrency` cancela un run viejo si llega otro push a la misma rama, y `timeout-minutes: 10` evita que un job se quede colgado.

Hay un segundo workflow, [`check-db.yml`](../.github/workflows/check-db.yml), que revisa que solo la capa `repositories/` use la base de datos.

## Si un paso falla

El check queda en rojo en el PR y ese cambio no se une ni se despliega, porque producción se actualiza solo desde `main`. Se revisa el log del paso en Actions, se reproduce en local con `npm test` o `npm run test:coverage`, se corrige en la misma rama y el pipeline vuelve a correr solo con el push.
