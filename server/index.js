require("dotenv").config();
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const SALT_ROUNDS = 10;

// ── Database connection pool ──────────────────────────────────────────────────
const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.urlencoded({ extended: true })); // parse form bodies
app.use(express.json());

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,     // not accessible via JS
      maxAge: 1000 * 60 * 60 * 2, // 2 hours
    },
  })
);

// ── Auth guard middleware ─────────────────────────────────────────────────────
function requireLogin(req, res, next) {
  if (req.session && req.session.email) {
    return next();
  }
  res.redirect("/");
}

// ── Serve static files from /public ──────────────────────────────────────────
// home.html is NOT served as a plain static file — it goes through requireLogin
const publicDir = path.join(__dirname, "../public");
app.use(
  express.static(publicDir, {
    // Block direct access to home.html via static middleware
    index: false,
  })
);

// ── Routes: pages ─────────────────────────────────────────────────────────────
app.get("/", (req, res) => {
  // If already logged in, skip login page
  if (req.session.email) return res.redirect("/home");
  res.sendFile(path.join(publicDir, "index.html"));
});

app.get("/signup", (req, res) => {
  res.sendFile(path.join(publicDir, "signup.html"));
});

// Protected home page
app.get("/home", requireLogin, (req, res) => {
  res.sendFile(path.join(publicDir, "home.html"));
});

// ── Routes: auth API ──────────────────────────────────────────────────────────

// POST /auth/signup
app.post("/auth/signup", async (req, res) => {
  const { email, password, confirm_password } = req.body;

  if (!email || !password || !confirm_password) {
    return res.status(400).send("All fields are required.");
  }

  if (password !== confirm_password) {
    return res.status(400).send("Passwords do not match.");
  }

  try {
    // Check if email already exists (prepared statement — no SQL injection)
    const [rows] = await db.execute("SELECT id FROM users WHERE email = ?", [email]);
    if (rows.length > 0) {
      return res.status(409).send("Email is already registered.");
    }

    // Hash password with bcrypt
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    // Insert new user
    await db.execute("INSERT INTO users (email, password) VALUES (?, ?)", [
      email,
      hashedPassword,
    ]);

    // Redirect to login page on success
    res.redirect("/");
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).send("Server error. Please try again.");
  }
});

// POST /auth/login
app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).send("Email and password are required.");
  }

  try {
    // Fetch user by email (prepared statement)
    const [rows] = await db.execute("SELECT id, email, password FROM users WHERE email = ?", [
      email,
    ]);

    if (rows.length === 0) {
      return res.status(401).send("Invalid email or password.");
    }

    const user = rows[0];

    // Compare password with bcrypt hash
    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).send("Invalid email or password.");
    }

    // Store email in session
    req.session.email = user.email;

    res.redirect("/home");
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).send("Server error. Please try again.");
  }
});

// POST /auth/logout
app.post("/auth/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) console.error("Logout error:", err);
    res.redirect("/");
  });
});

// API: get logged-in user's email (used by home.html via fetch)
app.get("/api/me", requireLogin, (req, res) => {
  res.json({ email: req.session.email });
});

// ── Start server ──────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`MAPS NIT Jalandhar server running at http://localhost:${PORT}`);
});
