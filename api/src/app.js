const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const session = require("express-session");
const MySQLStore = require("express-mysql-session")(session);

const pool = require("./config/db");
const requireAuth = require("./middleware/requireAuth");

const authRoutes = require("./routes/auth");
const profileRoutes = require("./routes/profile");
const photoRoutes = require("./routes/photos");

const app = express();

app.disable("x-powered-by");

// ==========================================
// 1. Security middleware
// ==========================================

app.use(helmet());

app.use(
  cors({
    origin: process.env.WEB_ORIGIN || "http://localhost:3000",
    credentials: true,
  })
);

// ==========================================
// 2. Request parsing
// ==========================================

app.use(express.json({ limit: "20kb" }));

// ==========================================
// 3. API rate limiting
// ==========================================

app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
  })
);

// ==========================================
// 4. MySQL-backed session storage
// ==========================================

const sessionStore = new MySQLStore(
  {
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 24 * 60 * 60 * 1000,
    createDatabaseTable: false,
  },
  pool
);

sessionStore.onReady()
  .then(() => {
    console.log("MySQL session store ready");
  })
  .catch((error) => {
    console.error(
      "MySQL session store initialization failed:",
      error.message
    );
  });

// ==========================================
// 5. Session middleware
// IMPORTANT: Must run before protected routes
// ==========================================

app.use(
  session({
    name: "vybe.sid",
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    },
  })
);

// ==========================================
// 6. Basic API health check
// ==========================================

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");

    res.json({
      status: "ok",
      database: "connected",
    });
  } catch (error) {
    console.error(
      "Database health check failed:",
      error.message
    );

    res.status(503).json({
      status: "error",
      database: "unavailable",
    });
  }
});

// ==========================================
// 7. Protected test endpoint
// ==========================================

app.get("/api/protected", requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    message: "You have accessed a protected endpoint.",
    userId: req.session.userId,
  });
});

// ==========================================
// 8. API routes
// All routes are registered after session setup
// ==========================================

app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/photos", photoRoutes);

// ==========================================
// 9. Export application
// ==========================================

module.exports = app;