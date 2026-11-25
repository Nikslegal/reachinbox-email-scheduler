import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware";

import {
  createCampaign,
  getCampaigns,
  scheduleCampaign,
  pauseCampaign,
  resumeCampaign,
  cancelCampaign,
} from "../controllers/campaign.controller";

const router = Router();
router.use(requireAuth);

// Create a campaign
router.post("/", createCampaign);

// Get all campaigns
router.get("/", getCampaigns);

// Schedule emails
router.post("/:id/schedule", scheduleCampaign);

// Pause a campaign
router.post("/:id/pause", pauseCampaign);

// Resume a campaign
router.post("/:id/resume", resumeCampaign);

router.post("/:id/cancel", cancelCampaign);

export default router;