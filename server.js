const express = require("express");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/database");

const app = express();

// Global server configuration
require("./config/server-config")(app);

// Body + cookie parsing
app.use(express.json());
app.use(cookieParser());

// Routes
app.use("/api/auth", require("./routes/auth/auth.routes"));

// Global error handler (must be registered after all routes)
app.use(require("./middleware/globalError"));

function runServer() {
    connectDB()
        .then(() => {
            const PORT = process.env.PORT || 3000;

            app.listen(PORT, () => {
                console.log(`Server is running on http://localhost:${PORT}`);
            });
        })
        .catch((error) => {
            console.error("Error during database connection:", error.message);
            process.exit(1);
        });
}

runServer();