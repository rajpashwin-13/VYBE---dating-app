const pool = require("../config/db");

async function requireAuth(req, res, next) {
  try {
    // Check whether the session contains a user ID
    if (!req.session || !req.session.userId) {
      return res.status(401).json({
        authenticated: false,
        error: "Please log in to continue.",
      });
    }

    // Verify that the account exists and is active
    const [users] = await pool.query(
      "SELECT id FROM users WHERE id = ? AND account_status = 'active' AND email_verified = TRUE LIMIT 1",
      [req.session.userId]
    );

    if (users.length === 0) {
      return res.status(401).json({
        authenticated: false,
        error: "Your account is unavailable. Please log in again.",
      });
    }

    // Account is valid; continue to the protected route
    next();
  } catch (error) {
    console.error("Authentication check failed:", error.message);

    return res.status(500).json({
      authenticated: false,
      error: "Unable to verify your session. Please try again.",
    });
  }
}

module.exports = requireAuth;