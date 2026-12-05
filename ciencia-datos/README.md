# Riesgo de atraso en el pago · Ciencia de Datos II

Proyecto final de Ciencia de Datos II aplicado a **ISPAdmin**, el sistema con el que un proveedor de internet de Cofradía, Cortés administra clientes, planes, facturas y pagos.

**Problema:** el administrador se entera de que un cliente no va a pagar cuando ya acumula varios meses de deuda. Para ese momento la deuda es difícil de recuperar y la única salida es suspender el servicio.

**Solución:** un modelo de clasificación que estima, para cada cliente, la probabilidad de que su próxima factura pase de **30 días de atraso**. El resultado se muestra dentro de ISPAdmin como una lista de cobro ordenada por riesgo, con los motivos de cada cliente.

## Datos

- Fuente: base de datos MariaDB de ISPAdmin en producción, tablas `facturas`, `clientes`, `planes` y `movimientos_financieros`.
- Corte: 30 de noviembre de 2026.
- `datos/dataset_morosidad.csv`: 209 facturas de 24 clientes después de la limpieza. Los clientes se identifican solo por su id; no hay nombres, teléfonos ni documentos.
- `datos/eda.json`: indicadores del análisis exploratorio.

Limpieza principal, hecha en `etl.js`:

| Paso | Facturas |
|---|---|
| Extraídas | 242 |
| Excluidas por descuento del 100 % | 12 |
| Excluidas por haberse cargado tiempo después del mes facturado | 21 |
| Fecha de pago recuperada desde `movimientos_financieros` | 50 |
| Monto pagado imputado | 76 |
| Método de pago normalizado | 9 |
| **Dataset final** | **209** |

## Variable objetivo

En el EDA se vio que el 74 % de las facturas se atrasa al menos un día, casi siempre pocos días. Predecir "atraso mayor a 0" no aporta nada porque casi todo es positivo. Lo que le importa al negocio es el **atraso grave, de más de 30 días**: es cuando la deuda se vuelve difícil de cobrar y se decide suspender. Con ese objetivo las clases quedan balanceadas: 113 de 197 facturas etiquetadas.

Las 12 facturas pendientes que al corte llevaban menos de 30 días vencidas no tienen etiqueta todavía y se dejan fuera del entrenamiento.

## Variables y fuga de información

Las variables están en [`src/domain/riesgo/caracteristicas.js`](../src/domain/riesgo/caracteristicas.js), y ese mismo archivo lo usa la app. Para cada factura solo se usa lo que ya se sabía en su fecha: si una factura anterior seguía pendiente y llevaba menos de 30 días vencida, todavía no cuenta como grave ni como no grave.

| Variable | Descripción |
|---|---|
| `pendientes_vencidas` | Facturas anteriores vencidas y sin pagar a la fecha |
| `prom_dias_atraso_previo` | Promedio de días de atraso de las facturas anteriores |
| `tasa_grave_previa` | Proporción de facturas anteriores con más de 30 días de atraso |
| `facturas_previas`, `sin_historial`, `antiguedad_meses` | Historial del cliente |
| `precio_plan`, `tiene_descuento`, `dia_vencimiento` | Datos de la factura |

## Modelos y resultados

Partición temporal: entrenamiento con facturas hasta junio de 2026, que son 127, y prueba de julio a noviembre, que son 70. Además se hizo validación temporal en tres cortes. Todo está en `resultados/metricas.json`.

| Modelo | Recall | Precisión | F1 | AUC | AUC promedio de los 3 cortes |
|---|---|---|---|---|---|
| Regla simple: "si debe facturas vencidas, se atrasará" | 0.83 | 0.85 | 0.84 | 0.81 | 0.89 |
| **Regresión logística** | 0.76 | 0.86 | 0.81 | **0.90** | **0.93** |
| Árbol de decisión, profundidad 3 | 0.83 | 0.77 | 0.80 | 0.71 | 0.68 |
| Random Forest, 100 árboles | 0.85 | 0.85 | 0.85 | 0.90 | 0.94 |

**Modelo elegido: regresión logística.** Su capacidad de ordenar, medida con el AUC, está a la par del Random Forest. Además da una probabilidad interpretable, permite explicar cada predicción variable por variable y se puede usar en la app con unos pocos coeficientes. La regla simple clasifica casi igual de bien, pero solo dice sí o no: no permite ordenar a quién cobrar primero ni explicar por qué.

Umbrales usados en la app: **riesgo medio desde 0.40**, con recall de 0.80 y precisión de 0.83, y **riesgo alto desde 0.70**, con precisión de 0.90.

**Resultado para el negocio:** de julio a octubre, los 5 clientes que el modelo puso más arriba cada mes sí pasaron de 30 días de atraso: **20 de 20**.

## Integración con ISPAdmin

- `entrenar.js` exporta el modelo a [`src/domain/riesgo/modelo-entrenado.json`](../src/domain/riesgo/modelo-entrenado.json).
- La página **Riesgo de atraso** (`/riesgo`) calcula el riesgo de cada cliente con los datos del día y muestra la lista de cobro priorizada, con la deuda vencida y los motivos.
- Código: `src/repositories/RiesgoRepository.js`, `src/services/riesgo/RiesgoService.js`, `src/routes/riesgoRoutes.js` y `src/views/riesgo/index.ejs`. Las pruebas están en `tests/unit/riesgo.test.js`.

![Página de riesgo de atraso en ISPAdmin, con nombres anonimizados](resultados/demo_riesgo.png)

## Cómo reproducirlo

```bash
cd ciencia-datos
npm install
npm run etl        # opcional: vuelve a extraer los datos; necesita el .env de ISPAdmin
npm run entrenar   # compara los modelos y exporta el elegido
npm run graficas   # genera las gráficas en resultados/
```

Si se vuelve a correr `npm run etl` hoy, los números cambian porque la base sigue recibiendo pagos. El CSV versionado es el del corte del 30 de noviembre de 2026.

## Limitaciones

- Pocos datos: 24 clientes y 197 facturas etiquetadas. Las métricas pueden variar bastante con unos pocos clientes.
- El historial pesa mucho. Para clientes nuevos el modelo tiene poca información y casi siempre da riesgo bajo o medio.
- No hay variables externas, como ingresos del cliente, zona o cortes de servicio, que podrían explicar parte del atraso.
