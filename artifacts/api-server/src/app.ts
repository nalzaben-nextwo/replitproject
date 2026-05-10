import path from "path";
import express, { type Express } from "express";
import cors from "cors";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import rateLimit from "express-rate-limit";
import { pool } from "@workspace/db";
import router from "./routes";
import { enforceOrigin } from "./middlewares/enforceOrigin";
import { getAllowedOrigins } from "./lib/allowedOrigins";
import "./types";

const app: Express = express();

app.set("trust proxy", 1);

function buildCorsOrigin() {
  const list = getAllowedOrigins();
  if (list.length > 0) {
    return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
      if (!origin || list.includes(origin)) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    };
  }
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    cb(null, true);
  };
}

app.use(cors({
  credentials: true,
  origin: buildCorsOrigin(),
}));
app.use(express.json({ limit: "50kb" }));
app.use(express.urlencoded({ extended: true }));

const isProduction = process.env.NODE_ENV === "production";

const sessionSecret = process.env.SESSION_SECRET;
if (isProduction && !sessionSecret) {
  throw new Error("SESSION_SECRET environment variable is required in production");
}

const PgSession = connectPgSimple(session);

app.use(session({
  store: new PgSession({
    pool,
    tableName: "user_sessions",
    createTableIfMissing: true,
  }),
  secret: sessionSecret || "dev-only-session-secret-not-for-production",
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: isProduction,
    httpOnly: true,
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000,
  },
}));

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});

app.use("/api/auth/register", authRateLimit);
app.use("/api/auth/login", authRateLimit);
app.use("/api/auth/verify-otp", authRateLimit);

const aiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = req.session.userId;
    return userId !== undefined ? `user:${userId}` : "unauthenticated";
  },
  validate: { xForwardedForHeader: false },
  message: { message: "AI request limit reached. Please wait before sending more messages." },
});

app.use("/api/openai", aiRateLimit);

const policyImportRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = req.session.userId;
    return userId !== undefined ? `user:${userId}` : "unauthenticated";
  },
  validate: { xForwardedForHeader: false },
  message: { message: "Policy import limit reached. Please wait before importing more files." },
});

app.use("/api/policies/import", policyImportRateLimit);

const policyWriteRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = req.session.userId;
    return userId !== undefined ? `user:${userId}` : "unauthenticated";
  },
  validate: { xForwardedForHeader: false },
  message: { message: "Policy write limit reached. Please wait before creating or updating more policies." },
  skip: (req) => req.method === "GET" || req.method === "DELETE",
});

app.use("/api/policies", policyWriteRateLimit);

const storageUploadRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = req.session.userId;
    return userId !== undefined ? `user:${userId}` : "unauthenticated";
  },
  validate: { xForwardedForHeader: false },
  message: { message: "Upload limit reached. Please wait before requesting more upload URLs." },
});

app.use("/api/storage/uploads/request-url", storageUploadRateLimit);

app.use("/api", enforceOrigin);
app.use("/api", router);

if (isProduction) {
  const portalDist = path.resolve(process.cwd(), "artifacts/portal/dist/public");
  app.use(express.static(portalDist));
  app.use((_req, res) => {
    res.sendFile(path.join(portalDist, "index.html"));
  });
}

export default app;
