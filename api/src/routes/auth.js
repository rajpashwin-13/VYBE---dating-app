const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const { z } = require("zod");
const pool = require("../config/db");
const { sendVerificationEmail } = require("../services/email");

const router = express.Router();

const registrationSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(72),
  dateOfBirth: z.iso.date(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72),
});

function isAtLeast18(dateOfBirth) {
  const today = new Date();
  const dob = new Date(`${dateOfBirth}T00:00:00.000Z`);

  let age = today.getUTCFullYear() - dob.getUTCFullYear();

  const birthdayHasPassed =
    today.getUTCMonth() > dob.getUTCMonth() ||
    (today.getUTCMonth() === dob.getUTCMonth() &&
      today.getUTCDate() >= dob.getUTCDate());

  if (!birthdayHasPassed) age--;

  return age >= 18;
}

function createVerificationToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashVerificationToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// REGISTER
router.post("/register", async (req, res) => {
  const result = registrationSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: "Please provide a valid email, password, and date of birth.",
    });
  }

  const { email, password, dateOfBirth } = result.data;
  const normalizedEmail = email.toLowerCase();

  if (!isAtLeast18(dateOfBirth)) {
    return res.status(403).json({
      error: "You must be at least 18 years old to register.",
    });
  }

  let connection;

  const token = createVerificationToken();
  const tokenHash = hashVerificationToken(token);

  // Token expires in 30 minutes.
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

  try {
    const passwordHash = await bcrypt.hash(password, 12);

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [userResult] = await connection.execute(
      `INSERT INTO users (
        email,
        password_hash,
        date_of_birth,
        email_verification_token_hash,
        email_verification_expires_at
      )
      VALUES (?, ?, ?, ?, ?)`,
      [
        normalizedEmail,
        passwordHash,
        dateOfBirth,
        tokenHash,
        expiresAt,
      ]
    );

    await connection.commit();

    // Send email after the account has been committed.
    try {
      await sendVerificationEmail(normalizedEmail, token);
    } catch (emailError) {
      console.error("Verification email failed:", emailError.message);

      return res.status(503).json({
        message:
          "Your account was created, but the verification email could not be sent. Please try again later.",
        user: {
          id: userResult.insertId,
          email: normalizedEmail,
          emailVerified: false,
        },
      });
    }

    return res.status(201).json({
      message: "Account created. Check your email to verify your account.",
      user: {
        id: userResult.insertId,
        email: normalizedEmail,
        emailVerified: false,
      },
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "Unable to create an account with those details.",
      });
    }

    console.error("Registration failed:", error.message);

    return res.status(500).json({
      error: "Registration could not be completed. Please try again.",
    });
  } finally {
    if (connection) connection.release();
  }
});

// VERIFY EMAIL
router.post("/verify-email", async (req, res) => {
  const schema = z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/i),
  });

  const result = schema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: "A valid verification token is required.",
    });
  }

  const tokenHash = hashVerificationToken(result.data.token);

  try {
    const [users] = await pool.execute(
      `SELECT id
       FROM users
       WHERE email_verification_token_hash = ?
         AND email_verification_expires_at > UTC_TIMESTAMP()
         AND email_verified = 0
       LIMIT 1`,
      [tokenHash]
    );

    if (users.length === 0) {
      return res.status(400).json({
        error: "This verification link is invalid, expired, or already used.",
      });
    }

    const [updateResult] = await pool.execute(
      `UPDATE users
       SET email_verified = 1,
           email_verification_token_hash = NULL,
           email_verification_expires_at = NULL
       WHERE id = ?
         AND email_verification_token_hash = ?
         AND email_verification_expires_at > UTC_TIMESTAMP()
         AND email_verified = 0`,
      [users[0].id, tokenHash]
    );

    if (updateResult.affectedRows !== 1) {
      return res.status(400).json({
        error: "This verification link is invalid, expired, or already used.",
      });
    }

    return res.status(200).json({
      message: "Email verified successfully. You can now log in.",
    });
  } catch (error) {
    console.error("Email verification failed:", error.message);

    return res.status(500).json({
      error: "Email verification could not be completed. Please try again.",
    });
  }
});

// LOGIN
router.post("/login", async (req, res) => {
  const result = loginSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: "Please provide a valid email and password.",
    });
  }

  const { email, password } = result.data;

  try {
    const [users] = await pool.execute(
      `SELECT id, email, password_hash, account_status, email_verified
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email.toLowerCase()]
    );

    if (users.length === 0) {
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    const user = users[0];

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    if (user.account_status !== "active") {
      return res.status(403).json({
        error: "This account is currently unavailable.",
      });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        error: "Please verify your email before logging in.",
      });
    }

    // Regenerate the session after successful authentication.
req.session.regenerate((sessionError) => {
  if (sessionError) {
    console.error("Session regeneration failed:", sessionError.message);

    return res.status(500).json({
      error: "Login could not be completed. Please try again.",
    });
  }

  req.session.userId = user.id;

  req.session.save((saveError) => {
    if (saveError) {
      console.error("Session save failed:", saveError.message);

      return res.status(500).json({
        error: "Login could not be completed. Please try again.",
      });
    }

    return res.status(200).json({
      message: "Login successful.",
      user: {
        id: user.id,
        email: user.email,
        emailVerified: Boolean(user.email_verified),
      },
    });
  });
});
  } catch (error) {
    console.error("Login failed:", error.message);

    return res.status(500).json({
      error: "Login could not be completed. Please try again.",
    });
  }
});

// CHECK CURRENT SESSION
router.get("/me", async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({
      authenticated: false,
      error: "You are not logged in.",
    });
  }

  try {
    const [users] = await pool.execute(
      `SELECT id, email, email_verified
       FROM users
       WHERE id = ?
         AND account_status = 'active'
       LIMIT 1`,
      [req.session.userId]
    );

    if (users.length === 0 || !users[0].email_verified) {
      return req.session.destroy(() => {
        res.status(401).json({
          authenticated: false,
          error: "Your session is no longer valid.",
        });
      });
    }

    return res.status(200).json({
      authenticated: true,
      user: {
        id: users[0].id,
        email: users[0].email,
        emailVerified: Boolean(users[0].email_verified),
      },
    });
  } catch (error) {
    console.error("Session check failed:", error.message);

    return res.status(500).json({
      error: "Unable to check your login session.",
    });
  }
});

// LOGOUT
router.post("/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      console.error("Logout failed:", error.message);

      return res.status(500).json({
        error: "Unable to log out. Please try again.",
      });
    }

    res.clearCookie("vybe.sid", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });

    return res.status(200).json({
      message: "Logged out successfully.",
    });
  });
});

module.exports = router;