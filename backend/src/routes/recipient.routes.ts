import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware";
import { uploadRecipientsFile } from "../middleware/upload.middleware";
import { uploadRecipients } from "../controllers/recipient.controller";

const router = Router();
router.use(requireAuth);

router.post(
  "/upload",
  uploadRecipientsFile.single("file"),
  uploadRecipients
);

export default router;