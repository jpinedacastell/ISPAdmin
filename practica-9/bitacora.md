# Práctica 9 · Sesión agéntica documentada

**Código de verificación:** `LEARN-CAP-7AA6B634`
**Fecha:** 15 de diciembre de 2026
**Rama:** `feature/practica-9`

En esta sesión trabajé con un agente de IA sobre el repositorio para arreglar la subida de fotos en los comentarios de los tickets. Abajo están mis prompts, lo que propuso el agente, mi revisión del diff y lo que cambié después de revisarlo.

## El problema

Mientras probaba la cuenta demo en producción, el agente revisó las carpetas del servidor y avisó que `public/uploads/tickets` no existía. El código guardaba ahí las fotos de los comentarios, así que con mi cuenta real, al adjuntar una foto multer fallaba, el usuario veía un error 500 y el comentario no se guardaba. El manual y la presentación dicen que se pueden subir fotos, entonces era un bug visible para el cliente.

## Prompts

**Prompt 1**

> si, corrige lo de las fotos en los tickets

Fue la respuesta a la propuesta del agente de arreglarlo en otra rama. No le di más instrucciones a propósito, para ver qué hacía solo con el contexto del repositorio.

**Prompt 2**

> ayudame con este

Con la captura de los requisitos de esta práctica. Desde ahí revisé el diff del primer prompt antes de publicarlo y pedí los cambios de la sección "Mi revisión del diff".

## Qué propuso la IA

El agente trabajó en una copia aparte del repositorio (un `git worktree`), porque producción corre desde la carpeta principal con PM2 y no quería tocarla. Propuso este cambio en `src/routes/ticketsRoutes.js`:

1. Cambiar la ruta relativa `'public/uploads/tickets/'` por una absoluta con `path.join(__dirname, ...)` y crear la carpeta al iniciar con `fs.mkdirSync(..., { recursive: true })`. Es lo mismo que ya se hacía con los logos en `userRoutes.js`.
2. Aceptar solo PNG, JPG y WEBP de hasta 5 MB con `fileFilter` y `limits` de multer. Antes se aceptaba cualquier archivo, y como la carpeta está dentro de `public/`, alguien con sesión podía subir un `.html` con JavaScript y abrirlo desde el dominio.
3. Tomar la extensión del tipo de archivo y no del nombre que manda el navegador.
4. Responder un JSON con mensaje claro (400) cuando la foto no cumple, en vez de dejar que el error llegue al manejador global como un 500.
5. Agregar `public/uploads/` al `.gitignore` para que las fotos de los clientes no se suban a GitHub.

Para probarlo escribió un script que levanta la ruta con la base de datos simulada y manda cuatro peticiones: una foto válida, un `.html`, una foto de 6 MB y un comentario sin foto. Las 98 pruebas que ya existían siguieron pasando. Eso quedó en el commit `f0b5b2e`.

## Mi revisión del diff

**1. El primer diff cambiaba todo el archivo.** La primera versión mostraba 377 líneas cambiadas cuando el cambio real eran unas 40. El agente reescribió el archivo con fin de línea LF y el original tiene CRLF. Un diff así no se puede revisar en un pull request, porque el cambio importante queda escondido entre cientos de líneas que solo cambian de fin de línea, y además rompe el `git blame` de todo el archivo. Se restauraron los fin de línea originales antes del commit y el diff quedó en 42 líneas agregadas y 10 quitadas. Lo acepté porque se corrigió antes de publicar, pero es algo que hay que revisar siempre en el `--stat`.

**2. El error de formato usaba un código que significa otra cosa.** Cuando el archivo no era imagen, el `fileFilter` devolvía `MulterError('LIMIT_UNEXPECTED_FILE')`. En multer ese código significa que llegó un campo de archivo que no se esperaba, no que el formato sea incorrecto. Funcionaba porque luego se traducía al mensaje correcto, pero quien lea el código o un log va a entender otra cosa. Por Clean Code, los nombres tienen que decir lo que pasa. Lo cambié por un error propio con código `FORMATO_FOTO`.

**3. Si fallaba la base de datos, la foto quedaba huérfana.** multer guarda el archivo en el disco antes de que se ejecute el `INSERT` del comentario. Si la base falla, la petición responde 500 pero el archivo se queda en `public/uploads/tickets` sin ningún comentario que lo use. Es un problema de consistencia entre el disco y la base, y con el tiempo llena el servidor de archivos que nadie ve. Ahora, si el comentario no se guarda, se borra la foto en el `catch`.

**4. Las pruebas no quedaban en el repositorio.** El script de prueba estaba en una carpeta temporal fuera del proyecto. Sirvió para esa vez, pero el pipeline de CI no lo corre, así que si alguien rompe la subida más adelante nadie se va a enterar. Lo pasé a `tests/unit/ticketsFotos.test.js` con 7 pruebas: la carpeta existe, la extensión sale del tipo aunque el nombre diga `.html`, se rechazan archivos que no son imagen y fotos de más de 5 MB sin dejarlas en el disco, se borra la foto si falla la base, el comentario sin foto funciona y la cuenta demo no puede subir fotos.

**5. Lo que acepté con un límite claro.** El tipo de archivo (`mimetype`) lo manda el navegador, así que alguien podría mandar un archivo que no es imagen diciendo que es `image/png`. No lo corregí porque la extensión sale de ese tipo: el archivo se guarda como `.png` y el navegador nunca lo va a ejecutar como página. Revisar los primeros bytes del archivo sería más seguro, pero hoy solo suben fotos los usuarios con sesión, que son de mi empresa, así que por YAGNI lo dejo anotado y no lo agrego todavía.

## Resultado

| Commit | Qué hace |
|---|---|
| `f0b5b2e` | Propuesta del agente: crear la carpeta y aceptar solo imágenes |
| `b7d7ca0` | Mis correcciones 2 y 3: error de formato con nombre propio y borrar la foto huérfana |
| `9121d81` | Corrección 4: pruebas de la subida de fotos en el pipeline |
| `docs(practica-9)` | Esta bitácora, en el último commit de la rama |

- Pruebas unitarias: 105 de 105 pasan, 7 de ellas nuevas.
- La versión sube a `v1.7.1`, porque los cambios de código son `fix`.

## Qué aprendí

El agente encontró el bug y lo arregló rápido, y además cerró un problema de seguridad que yo no había pedido. Pero el primer diff no se podía revisar, las pruebas no iban a quedar y había un caso de error sin cubrir. Si hubiera unido el cambio sin leerlo, habría pasado todo eso. Lo que hago ahora es mirar primero el `--stat`, después leer cada cambio preguntando qué pasa si falla, y pedir que toda prueba que se haga quede en el repositorio para que la corra el CI.
