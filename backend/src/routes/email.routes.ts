import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware";
import { listScheduled, listSent, search } from "../controllers/email.controller";
const router = Router();
router.use(requireAuth);
router.get("/scheduled", listScheduled);
router.get("/sent", listSent);
router.get("/search", search);
export default router;
