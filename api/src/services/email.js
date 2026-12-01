const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_APP_PASSWORD,
  },
});

async function sendVerificationEmail(email, token) {
  const verificationUrl =
    `http://localhost:3000/verify-email?token=${encodeURIComponent(token)}`;

  await transporter.sendMail({
    from: `"VYBE" <${process.env.MAIL_USER}>`,
    to: email,
    subject: "Verify your VYBE account",
    text: [
      "Welcome to VYBE!",
      "",
      "Please verify your email address using the link below:",
      verificationUrl,
      "",
      "This link expires in 30 minutes.",
      "If you did not create a VYBE account, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto;">
        <h1 style="color: #F36B7F;">Welcome to VYBE</h1>
        <p>Please verify your email address to activate your account.</p>
        <p>
          <a href="${verificationUrl}"
             style="display:inline-block;padding:12px 20px;background:#F36B7F;color:white;text-decoration:none;border-radius:8px;">
            Verify my email
          </a>
        </p>
        <p>This link expires in 30 minutes.</p>
        <p>If you did not create a VYBE account, you can ignore this email.</p>
      </div>
    `,
  });
}

module.exports = { sendVerificationEmail };