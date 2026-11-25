import { Router } from "express";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { requireAuth } from "../middleware/auth.middleware";
import { emailQueue } from "../queues/email.queue";

const router = Router();

const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/admin/queues");
createBullBoard({
  queues: [new BullMQAdapter(emailQueue, { readOnlyMode: true })],
  serverAdapter,
});

router.use(requireAuth);
router.use("/queues", serverAdapter.getRouter());

export default router;
