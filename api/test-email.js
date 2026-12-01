require("dotenv").config();

const { sendVerificationEmail } = require("./src/services/email");

async function testEmail() {
  try {
    await sendVerificationEmail(
      process.env.MAIL_USER,
      "test-token-123"
    );

    console.log("Verification email sent successfully!");
  } catch (error) {
    console.error("Email test failed:", error.message);
  }
}

testEmail();