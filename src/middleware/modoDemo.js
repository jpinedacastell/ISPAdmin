const { enModoDemo, ejecutarComo } = require('../config/contextoDemo');

const MENSAJE_BLOQUEO = 'Esta opción no está disponible en la cuenta demo.';

// Desde aquí, la petición usa la base demo si el usuario de la sesión es el demo
function usarBaseSegunSesion(req, res, next) {
    const demo = req.session?.user?.demo === true;
    res.locals.modoDemo = demo;
    ejecutarComo(demo, next);
}

/** Impide una acción al usuario demo. Con `volver` redirige; sin él responde JSON. */
const bloquearEnDemo = (volver) => (req, res, next) => {
    if (!enModoDemo()) return next();
    if (!volver) return res.status(403).json({ success: false, error: MENSAJE_BLOQUEO });
    req.flash('error_msg', MENSAJE_BLOQUEO);
    return res.redirect(volver);
};

module.exports = { usarBaseSegunSesion, bloquearEnDemo, MENSAJE_BLOQUEO };
