
import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";

export const checkHealth = async (req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      status: "success",
      message: "Reachinbox API is healthy",
      database: "connected",
      emailTransport: env.EMAIL_TRANSPORT,
      timestamp: new Date()
    });
  } catch (error) {
    console.error("Health check failed:", error);

    res.status(500).json({
      status: "error",
      message: "Database connection failed",
      database: "disconnected"
    });
  }
};
