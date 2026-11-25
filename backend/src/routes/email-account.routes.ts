
import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware";

import {
  addEmailAccount,
  getEmailAccounts,
  deleteEmailAccount,
  verifyEmailAccount,
} from "../controllers/email-account.controller";

const router = Router();
router.use(requireAuth);

// Add a sender email account
router.post("/", addEmailAccount);

// Get all sender email accounts
router.get("/", getEmailAccounts);

router.post("/:id/verify", verifyEmailAccount);

// Delete a sender email account
router.delete("/:id", deleteEmailAccount);

export default router;
