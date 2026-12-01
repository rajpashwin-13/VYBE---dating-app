require("dotenv").config();

const app = require("./app");
const pool = require("./config/db");

const PORT = Number(process.env.PORT || 4000);

async function startServer() {
  try {
    await pool.query("SELECT 1");

    const server = app.listen(PORT, () => {
      console.log(`VYBE API running at http://localhost:${PORT}`);
      console.log("MySQL connection successful");
    });

    function shutdown() {
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    }

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (error) {
    console.error("Could not connect to MySQL:", error.message);
    process.exit(1);
  }
}

startServer();