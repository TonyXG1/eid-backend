import "dotenv/config";
import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import pg from "pg";

const { Pool } = pg;

const creators = [
  "483726591",
  "902514638",
  "176839245",
  "650291874",
  "317468920",
];

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || "user",
  password: process.env.DB_PASSWORD || "password",
  database: process.env.DB_NAME || "mydb",
});

const app = express();
app.use(cors({ origin: ["http://localhost:3000"], credentials: true }));
app.use(express.json());

/**
 * Имитация на проверка на документ и гражданство.
 * В реалност тук бихте викали eID доставчик (Evrotrust) и бихте валидирали подпис/асершън.
 */
function mockCheckDocument({ idNumber, nationality, dob }) {
  // Минимални правила за демонстрация:
  const isBG = (nationality || "").toUpperCase() === "BG";
  const idOk = typeof idNumber === "string" && idNumber.length >= 6;
  const dobOk = /^\d{4}-\d{2}-\d{2}$/.test(dob || ""); // YYYY-MM-DD
  return isBG && idOk && dobOk;
}

/** POST /eid/verify  -> връща JWT, ако „проверката“ мине */
app.post("/eid/verify", async (req, res) => {
  const { idNumber, nationality, dob } = req.body || {};
  if (!mockCheckDocument({ idNumber, nationality, dob })) {
    return res
      .status(401)
      .json({ ok: false, error: "eID verification failed" });
  }

  if (creators.includes(idNumber)) {
    console.log("Creator");
    const token = jwt.sign(
      {
        citizenBG: true,
        creator: true,
        loa: "MOCK_EID", // Level of Assurance (фиктивно)
        iat: Math.floor(Date.now() / 1000),
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    res.json({ ok: true, token });
    return;
  }

  try {
    await pool.query("Insert into eid (number_eid) VALUES ($1)", [idNumber]);
  } catch (error) {
    if (error.code === "23505") {
      res.status(400).json({
        ok: false,
        error: "Този номер на лична карта вече е подал глас.",
      });
    }
    res.status(500).json({ ok: false, error: "Грешка с базата данни." });
  }

  const token = jwt.sign(
    {
      citizenBG: true,
      creator: false,
      loa: "MOCK_EID", // Level of Assurance (фиктивно)
      iat: Math.floor(Date.now() / 1000),
    },
    process.env.JWT_SECRET,
    { expiresIn: "10m" }
  );

  res.json({ ok: true, token });
});

/** Middleware за защита на маршрути с JWT */
function requireBG(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload.citizenBG)
      return res.status(403).json({ error: "Not BG citizen" });
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid/expired token" });
  }
}

/** Пример защитен ресурс (по желание) */
app.get("/eid/protected", requireBG, (req, res) => {
  res.json({ ok: true, msg: "You are allowed", user: req.user });
});

app.listen(process.env.PORT, () => {
  console.log(
    `Mock eID server running on http://localhost:${process.env.PORT}`
  );
});
