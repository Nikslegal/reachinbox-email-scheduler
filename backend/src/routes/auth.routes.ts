
import { Router, Request, Response, NextFunction } from "express";
import passport from "../config/passport";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";

const router = Router();
const defaultFrontendOrigin = new URL(env.FRONTEND_URL).origin;

function resolveFrontendOrigin(value: unknown): string {
  if (typeof value !== "string") return defaultFrontendOrigin;

  try {
    const origin = new URL(value).origin;
    if (origin === value && origin === defaultFrontendOrigin) return origin;
  } catch {
    // Untrusted or malformed redirect values fall back to the configured origin.
  }

  return defaultFrontendOrigin;
}

router.post("/register", async (req: Request, res: Response) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim().toLowerCase() : "";
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const confirmPassword = typeof req.body.confirmPassword === "string" ? req.body.confirmPassword : "";

  if (!username || !email || !password || !confirmPassword) {
    return res.status(400).json({ status: "error", message: "Username, email and password fields are required" });
  }
  if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
    return res.status(400).json({ status: "error", message: "Username must be 3-30 characters and contain only letters, numbers, dots, underscores or hyphens" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ status: "error", message: "Enter a valid email address" });
  }
  if (password.length < 8) {
    return res.status(400).json({ status: "error", message: "Password must be at least 8 characters" });
  }
  if (password !== confirmPassword) {
    return res.status(400).json({ status: "error", message: "Passwords do not match" });
  }

  try {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { username: true, email: true },
    });
    if (existing?.username === username) {
      return res.status(409).json({ status: "error", message: "Username is already registered" });
    }
    if (existing?.email === email) {
      return res.status(409).json({ status: "error", message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { username, email, name: username, passwordHash },
      select: { id: true, username: true, name: true, email: true, image: true, googleId: true },
    });

    req.session.regenerate((regenerateError) => {
      if (regenerateError) return res.status(500).json({ status: "error", message: "Could not establish a secure session" });
      req.login(user, (loginError) => {
        if (loginError) return res.status(500).json({ status: "error", message: "Could not establish a login session" });
        return res.status(201).json({ status: "success", message: "Account registered successfully", user });
      });
    });
  } catch (error) {
    console.error("Registration failed:", error);
    return res.status(500).json({ status: "error", message: "Registration failed" });
  }
});

router.post("/login", async (req: Request, res: Response) => {
  const identifier = typeof req.body.usernameOrEmail === "string" ? req.body.usernameOrEmail.trim() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  if (!identifier || !password) {
    return res.status(400).json({ status: "error", message: "Username or email and password are required" });
  }

  try {
    const normalized = identifier.toLowerCase();
    const user = await prisma.user.findFirst({
      where: { OR: [{ username: normalized }, { email: normalized }] },
    });
    if (!user?.passwordHash) {
      return res.status(401).json({ status: "error", message: "Invalid username/email or password" });
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ status: "error", message: "Invalid username/email or password" });
    }

    const sessionUser = { id: user.id, username: user.username, googleId: user.googleId, name: user.name, email: user.email, image: user.image };
    req.session.regenerate((regenerateError) => {
      if (regenerateError) return res.status(500).json({ status: "error", message: "Could not establish a secure session" });
      req.login(sessionUser, (loginError) => {
        if (loginError) return res.status(500).json({ status: "error", message: "Login failed" });
        return res.status(200).json({ status: "success", message: "Logged in successfully", user: sessionUser });
      });
    });
  } catch (error) {
    console.error("Password login failed:", error);
    return res.status(500).json({ status: "error", message: "Login failed" });
  }
});

// Start Google OAuth login
router.get(
  "/google",
  (req: Request, res: Response, next: NextFunction) => {
    req.session.oauthFrontendOrigin = resolveFrontendOrigin(req.query.returnTo);
    req.session.save((error) => {
      if (error) return next(error);
      passport.authenticate("google", {
        scope: ["profile", "email"],
      })(req, res, next);
    });
  }
);

// Handle Google OAuth callback
router.get(
  "/google/callback",
  passport.authenticate("google", {
    failureRedirect: "/api/auth/failed",
  }),
  (req: Request, res: Response) => {
    const frontendOrigin = resolveFrontendOrigin(req.session.oauthFrontendOrigin);
    req.session.regenerate((error) => {
      if (error) return res.status(500).json({ status: "error", message: "Could not establish a secure session" });
      req.login(req.user!, (loginError) => {
        if (loginError) return res.status(500).json({ status: "error", message: "Could not establish a login session" });
        res.redirect(new URL("/", frontendOrigin).toString());
      });
    });
  }
);

// Authentication failure
router.get("/failed", (req: Request, res: Response) => {
  const failureUrl = new URL("/", resolveFrontendOrigin(req.session.oauthFrontendOrigin));
  failureUrl.searchParams.set("auth", "google-failed");
  return res.redirect(failureUrl.toString());
});

// Get current logged-in user
router.get("/me", (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({
      status: "error",
      message: "Not authenticated",
    });
  }

  const user = req.user as Express.User;
  return res.status(200).json({
    status: "success",
    user: {
      id: user.id,
      googleId: user.googleId,
      username: user.username,
      name: user.name,
      email: user.email,
      image: user.image,
    },
  });
});

// Logout
router.post(
  "/logout",
  (req: Request, res: Response, next: NextFunction) => {
    req.logout((error) => {
      if (error) {
        return next(error);
      }

      req.session.destroy((sessionError) => {
        if (sessionError) {
          return next(sessionError);
        }

        res.clearCookie("connect.sid", {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
        });

        return res.status(200).json({
          status: "success",
          message: "Logged out successfully",
        });
      });
    });
  }
);

export default router;
