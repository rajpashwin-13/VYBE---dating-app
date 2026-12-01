const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const pool = require("../config/db");
const requireAuth = require("../middleware/requireAuth");

const router = express.Router();

// Store uploaded photos outside the publicly served frontend.
const uploadDirectory = path.join(__dirname, "../../uploads/profile-photos");

fs.mkdirSync(uploadDirectory, { recursive: true });

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_PHOTOS = 6;

const allowedTypes = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const storage = multer.diskStorage({
  destination: (req, file, callback) => {
    callback(null, uploadDirectory);
  },

  filename: (req, file, callback) => {
    const extension = allowedTypes[file.mimetype];

    callback(
      null,
      `${req.session.userId}-${crypto.randomUUID()}${extension}`
    );
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    if (!allowedTypes[file.mimetype]) {
      return callback(
        new Error("Only JPEG, PNG, and WebP images are allowed.")
      );
    }

    callback(null, true);
  },
});

// Upload one photo for the logged-in user.
router.post(
  "/",
  requireAuth,
  (req, res, next) => {
    upload.single("photo")(req, res, (error) => {
      if (!error) return next();

      if (error instanceof multer.MulterError) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? "Photos must be 5 MB or smaller."
            : error.code === "LIMIT_FILE_COUNT"
              ? "Upload one photo at a time."
              : "Unable to process this photo.";

        return res.status(400).json({ error: message });
      }

      return res.status(400).json({
        error: error.message || "Invalid photo upload.",
      });
    });
  },
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: "Please choose a photo to upload.",
      });
    }

    const userId = req.session.userId;
    const relativePath = path.posix.join(
      "profile-photos",
      req.file.filename
    );

    let connection;

    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [existingPhotos] = await connection.query(
        `SELECT id, is_primary
         FROM profile_photos
         WHERE user_id = ?
         FOR UPDATE`,
        [userId]
      );

      if (existingPhotos.length >= MAX_PHOTOS) {
        await connection.rollback();
        await fs.promises.unlink(req.file.path).catch(() => {});

        return res.status(400).json({
          error: `You can upload up to ${MAX_PHOTOS} photos.`,
        });
      }

      const isPrimary = existingPhotos.length === 0 ? 1 : 0;
      const displayOrder = existingPhotos.length;

      const [result] = await connection.query(
        `INSERT INTO profile_photos
          (user_id, photo_path, is_primary, display_order)
         VALUES (?, ?, ?, ?)`,
        [userId, relativePath, isPrimary, displayOrder]
      );

      await connection.commit();

      return res.status(201).json({
        message: "Photo uploaded successfully.",
        photo: {
          id: result.insertId,
          photo_path: relativePath,
          is_primary: Boolean(isPrimary),
          display_order: displayOrder,
        },
      });
    } catch (error) {
      if (connection) {
        await connection.rollback().catch(() => {});
      }

      await fs.promises.unlink(req.file.path).catch(() => {});

      console.error("Photo upload failed:", error.message);

      return res.status(500).json({
        error: "Unable to save your photo.",
      });
    } finally {
      if (connection) connection.release();
    }
  }
);

// List the logged-in user's photos.
router.get("/", requireAuth, async (req, res) => {
  try {
    const [photos] = await pool.query(
      `SELECT id, photo_path, is_primary, display_order, created_at
       FROM profile_photos
       WHERE user_id = ?
       ORDER BY is_primary DESC, display_order ASC, id ASC`,
      [req.session.userId]
    );

    return res.json({ photos });
  } catch (error) {
    console.error("Get photos failed:", error.message);

    return res.status(500).json({
      error: "Unable to retrieve your photos.",
    });
  }
});

module.exports = router;