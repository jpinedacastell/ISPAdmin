const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { verifyToken, checkNotAuthenticated } = require('../middleware/auth');
const { ejecutarComo } = require('../config/contextoDemo');
const { bloquearEnDemo } = require('../middleware/modoDemo');
const authController = require('../controllers/authController');
const authService = require('../services/auth');
const { RESULTADO_PASSWORD } = require('../services/auth/AuthService');
const { LimiteIntentos, mensajeBloqueo } = require('../domain/seguridad/limiteIntentos');

// 5 fallos seguidos con el mismo usuario lo bloquean 15 minutos
const limiteLogin = new LimiteIntentos();

// Validaciones
const validarLogin = [
  body('usuario').notEmpty().withMessage('El usuario es requerido'),
  body('password').notEmpty().withMessage('La contraseña es requerida')
];

const validarCambioPassword = [
  body('passwordActual').notEmpty().withMessage('La contraseña actual es requerida'),
  body('passwordNuevo')
    .isLength({ min: 6 })
    .withMessage('La nueva contraseña debe tener al menos 6 caracteres')
];

// Ruta de login (GET) - CORREGIDA
router.get('/login', checkNotAuthenticated, authController.mostrarLogin); // <--- ERROR AQUÍ

// Ruta para procesar el login
router.post('/login', validarLogin, async (req, res) => {
    try {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ success: false, error: errores.array()[0].msg });
        }

        const { usuario, password } = req.body;

        const bloqueo = limiteLogin.estado(usuario);
        if (bloqueo.bloqueado) {
            res.set('Retry-After', String(bloqueo.segundosRestantes));
            return res.status(429).json({ success: false, error: mensajeBloqueo(bloqueo.segundosRestantes) });
        }

        // El usuario demo solo existe en la base demo
        const esDemo = Boolean(process.env.DEMO_USUARIO) && usuario === process.env.DEMO_USUARIO;
        const admin = await ejecutarComo(esDemo, () => authService.autenticar(usuario, password));
        if (!admin) {
            const despues = limiteLogin.registrarFallo(usuario);
            if (despues.bloqueado) {
                console.warn(`Login bloqueado por intentos fallidos: ${String(usuario).slice(0, 50)}`);
                res.set('Retry-After', String(despues.segundosRestantes));
                return res.status(429).json({ success: false, error: mensajeBloqueo(despues.segundosRestantes) });
            }
            return res.status(401).json({
                success: false,
                error: 'Usuario o contraseña incorrectos'
            });
        }
        limiteLogin.limpiar(usuario);

        // Guardar usuario en sesión
        req.session.user = { ...admin, demo: esDemo };

        // Asegurarse de que la sesión se guarde antes de responder
        req.session.save((err) => {
            if (err) {
                console.error('Error al guardar la sesión:', err);
                return res.status(500).json({
                    success: false,
                    error: 'Error al iniciar sesión'
                });
            }

            // Enviar respuesta exitosa
            res.json({
                success: true,
                redirect: '/dashboard'
            });
        });
    } catch (error) {
        console.error('Error en login:', error);
        res.status(500).json({
            success: false,
            error: 'Error al procesar el login'
        });
    }
});

// Ruta para obtener perfil
router.get('/perfil', verifyToken, async (req, res) => {
    try {
        const perfil = await authService.perfilBasico(req.session.user.id);
        if (!perfil) {
            return res.status(404).json({ error: 'Usuario no encontrado' });
        }
        res.json(perfil);
    } catch (error) {
        console.error('Error al obtener perfil:', error);
        res.status(500).json({ error: 'Error al obtener perfil' });
    }
});

// Ruta para cambiar contraseña
router.post('/cambiar-password', verifyToken, bloquearEnDemo(), validarCambioPassword, async (req, res) => {
    try {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ error: errores.array()[0].msg });
        }

        const { passwordActual, passwordNuevo } = req.body;
        
        const resultado = await authService.verificarPassword(req.session.user.id, passwordActual);
        if (resultado === RESULTADO_PASSWORD.USUARIO_NO_ENCONTRADO) {
            return res.status(404).json({ error: 'Usuario no encontrado' });
        }
        if (resultado === RESULTADO_PASSWORD.INCORRECTA) {
            return res.status(401).json({ error: 'Contraseña actual incorrecta' });
        }

        await authService.cambiarPassword(req.session.user.id, passwordNuevo);

        res.json({ message: 'Contraseña actualizada exitosamente' });
    } catch (error) {
        console.error('Error al cambiar contraseña:', error);
        res.status(500).json({ error: 'Error al cambiar contraseña' });
    }
});

// Ruta de logout
router.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Error al cerrar sesión:', err);
            return res.status(500).json({
                success: false,
                error: 'Error al cerrar sesión'
            });
        }
        res.redirect('/auth/login');
    });
});

module.exports = router;
module.exports.limiteLogin = limiteLogin;