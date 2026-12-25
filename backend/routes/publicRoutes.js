const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { publicShare } = require("../controllers/shareLinkController");

const router = express.Router();

const publicShareLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
});

router.get("/public/share/:token", publicShareLimiter, publicShare);

module.exports = router;
