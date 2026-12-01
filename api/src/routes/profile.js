const express = require("express");
const pool = require("../config/db");
const requireAuth = require("../middleware/requireAuth");

const router = express.Router();

// GET: Retrieve the logged-in user's profile
router.get("/", requireAuth, async (req, res) => {
  try {
    const [profiles] = await pool.query(
      `SELECT user_id, display_name, bio, interests, gender,
              interested_in, region, discoverable, created_at, updated_at
       FROM profiles
       WHERE user_id = ?
       LIMIT 1`,
      [req.session.userId]
    );

    if (profiles.length === 0) {
      return res.status(404).json({
        error: "Profile not found. Please create your profile.",
      });
    }

    return res.json({ profile: profiles[0] });
  } catch (error) {
    console.error("Get profile failed:", error.message);

    return res.status(500).json({
      error: "Unable to retrieve your profile.",
    });
  }
});

// PUT: Create or update the logged-in user's profile
router.put("/", requireAuth, async (req, res) => {
  try {
    const {
      displayName,
      bio,
      interests,
      gender,
      interestedIn,
      region,
      discoverable,
    } = req.body;

    // Validate required fields
    if (
      typeof displayName !== "string" ||
      !displayName.trim() ||
      displayName.trim().length > 40
    ) {
      return res.status(400).json({
        error: "Display name is required and must be at most 40 characters.",
      });
    }

    if (bio !== undefined && bio !== null &&
        (typeof bio !== "string" || bio.length > 500)) {
      return res.status(400).json({
        error: "Bio must be at most 500 characters.",
      });
    }

    if (
      interests !== undefined &&
      (!Array.isArray(interests) ||
        !interests.every((item) => typeof item === "string"))
    ) {
      return res.status(400).json({
        error: "Interests must be a list of text values.",
      });
    }

    if (
      interestedIn !== undefined &&
      (!Array.isArray(interestedIn) ||
        !interestedIn.every((item) => typeof item === "string"))
    ) {
      return res.status(400).json({
        error: "Dating preferences must be a list of text values.",
      });
    }

    if (
      gender !== undefined &&
      gender !== null &&
      (typeof gender !== "string" || gender.length > 40)
    ) {
      return res.status(400).json({
        error: "Gender must be at most 40 characters.",
      });
    }

    if (
      region !== undefined &&
      region !== null &&
      (typeof region !== "string" || region.length > 100)
    ) {
      return res.status(400).json({
        error: "Region must be at most 100 characters.",
      });
    }

    if (
      discoverable !== undefined &&
      typeof discoverable !== "boolean" &&
      discoverable !== 0 &&
      discoverable !== 1
    ) {
      return res.status(400).json({
        error: "Discoverable must be true or false.",
      });
    }

    await pool.query(
      `INSERT INTO profiles
        (user_id, display_name, bio, interests, gender,
         interested_in, region, discoverable)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         display_name = VALUES(display_name),
         bio = VALUES(bio),
         interests = VALUES(interests),
         gender = VALUES(gender),
         interested_in = VALUES(interested_in),
         region = VALUES(region),
         discoverable = VALUES(discoverable)`,
      [
        req.session.userId,
        displayName.trim(),
        bio ?? null,
        JSON.stringify(interests ?? []),
        gender ?? null,
        JSON.stringify(interestedIn ?? []),
        region ?? null,
        discoverable === undefined ? 1 : Number(discoverable),
      ]
    );

    return res.json({
      message: "Profile saved successfully.",
    });
  } catch (error) {
    console.error("Save profile failed:", error.message);

    return res.status(500).json({
      error: "Unable to save your profile.",
    });
  }
});

module.exports = router;