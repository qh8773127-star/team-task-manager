const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { protect } = require('../middlewares/authMiddleware');

const resendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || normalizeKey(req.body?.email) || ipKeyGenerator(req.ip),
});

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => normalizeKey(req.body?.email) || ipKeyGenerator(req.ip),
});

const normalizeKey = (email) => typeof email === 'string'
  ? email.trim().toLowerCase()
  : null;

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/logout', (req, res) => res.set("Allow", "POST").status(405).json({ code: "METHOD_NOT_ALLOWED", error: "Use POST to log out." }));
router.post('/logout', authController.logout);
router.get('/me', authController.getMe);
router.get("/users", authController.getAllUsers);
router.post("/verify-email", authController.verifyEmail);
router.post("/resend-verification", resendLimiter, authController.resendVerification);
router.post("/logout-all", protect, authController.logoutAll);
router.get("/sessions", protect, authController.listSessions);
router.delete("/sessions/:sessionId", protect, authController.revokeSession);
router.post("/forgot-password", forgotLimiter, authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);
router.post("/change-password", protect, authController.changePassword);

module.exports = router;