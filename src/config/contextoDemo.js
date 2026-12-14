const { AsyncLocalStorage } = require('node:async_hooks');

// Guarda, por cada petición, si la hizo el usuario demo
const contexto = new AsyncLocalStorage();

const enModoDemo = () => contexto.getStore()?.demo === true;

/** Ejecuta `trabajo` usando la base demo o la real. */
const ejecutarComo = (demo, trabajo) => contexto.run({ demo }, trabajo);

module.exports = { enModoDemo, ejecutarComo };
