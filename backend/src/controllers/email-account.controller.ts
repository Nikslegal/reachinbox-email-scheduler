
import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { encrypt } from "../utils/encryption";
import { createSMTPTransporter } from "../config/smtp";
import { env } from "../config/env";

// Add a new sender account or reactivate an inactive account
export const addEmailAccount = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in first",
      });
    }

    const {
      email,
      displayName,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPassword,
      hourlyLimit,
    } = req.body;

    if (
      typeof email !== "string" ||
      !email.trim() ||
      typeof smtpHost !== "string" ||
      !smtpHost.trim() ||
      typeof smtpUser !== "string" ||
      !smtpUser.trim() ||
      typeof smtpPassword !== "string" ||
      !smtpPassword
    ) {
      return res.status(400).json({
        status: "error",
        message: "Email, SMTP host, username, and password are required",
      });
    }

    const port = smtpPort ?? 587;
    const limit = hourlyLimit ?? env.DEFAULT_HOURLY_LIMIT;
    const normalizedEmail = email.trim().toLowerCase();

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({
        status: "error",
        message: "Invalid SMTP port",
      });
    }

    if (!Number.isInteger(limit) || limit < 1) {
      return res.status(400).json({
        status: "error",
        message: "Hourly limit must be a positive integer",
      });
    }

    const encryptedPassword = encrypt(smtpPassword);

    const existingAccount = await prisma.emailAccount.findUnique({
      where: {
        userId_email: {
          userId: req.user.id,
          email: normalizedEmail,
        },
      },
    });

    if (existingAccount?.isActive) {
      return res.status(409).json({
        status: "error",
        message: "This sender email account is already added.",
      });
    }

    const account = existingAccount
      ? await prisma.emailAccount.update({
          where: {
            id: existingAccount.id,
          },
          data: {
            displayName:
              typeof displayName === "string" ? displayName.trim() : null,
            smtpHost: smtpHost.trim(),
            smtpPort: port,
            smtpUser: smtpUser.trim(),
            encryptedSmtpPassword: encryptedPassword,
            hourlyLimit: limit,
            isActive: true,
          },
          select: {
            id: true,
            email: true,
            displayName: true,
            smtpHost: true,
            smtpPort: true,
            smtpUser: true,
            hourlyLimit: true,
            isActive: true,
            createdAt: true,
          },
        })
      : await prisma.emailAccount.create({
          data: {
            userId: req.user.id,
            email: normalizedEmail,
            displayName:
              typeof displayName === "string" ? displayName.trim() : null,
            smtpHost: smtpHost.trim(),
            smtpPort: port,
            smtpUser: smtpUser.trim(),
            encryptedSmtpPassword: encryptedPassword,
            hourlyLimit: limit,
          },
          select: {
            id: true,
            email: true,
            displayName: true,
            smtpHost: true,
            smtpPort: true,
            smtpUser: true,
            hourlyLimit: true,
            isActive: true,
            createdAt: true,
          },
        });

    return res.status(existingAccount ? 200 : 201).json({
      status: "success",
      message: existingAccount
        ? "Sender email account reactivated successfully"
        : "Sender email account added successfully",
      account,
    });
  } catch (error) {
    console.error("Add email account error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to add sender email account",
    });
  }
};

// Get active sender accounts belonging to the logged-in user
export const getEmailAccounts = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in first",
      });
    }

    const accounts = await prisma.emailAccount.findMany({
      where: {
        userId: req.user.id,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        hourlyLimit: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      status: "success",
      count: accounts.length,
      accounts,
    });
  } catch (error) {
    console.error("Get email accounts error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to fetch sender email accounts",
    });
  }
};

// Soft-delete a sender account without deleting campaign history
export const deleteEmailAccount = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in first",
      });
    }

    const id = req.params.id;

    if (typeof id !== "string" || !id.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Invalid email account ID",
      });
    }

    const account = await prisma.emailAccount.findFirst({
      where: {
        id,
        userId: req.user.id,
      },
    });

    if (!account) {
      return res.status(404).json({
        status: "error",
        message: "Sender email account not found",
      });
    }

    const pendingEmails = await prisma.scheduledEmail.count({
      where: {
        emailAccountId: id,
        status: {
          in: ["PENDING", "QUEUED", "SENDING"],
        },
      },
    });

    if (pendingEmails > 0) {
      return res.status(409).json({
        status: "error",
        message: `Cannot delete this account. It has ${pendingEmails} pending or active emails.`,
      });
    }

    await prisma.emailAccount.update({
      where: {
        id: account.id,
      },
      data: {
        isActive: false,
      },
    });

    return res.status(200).json({
      status: "success",
      message: "Sender email account deleted successfully",
    });
  } catch (error) {
    console.error("Delete email account error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to delete sender email account",
    });
  }
};

// Verify SMTP connection without sending an email
export const verifyEmailAccount = async (req: Request, res: Response) => {
  let transporter: ReturnType<typeof createSMTPTransporter> | undefined;

  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in first",
      });
    }

    const id = req.params.id;

    if (typeof id !== "string" || !id.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Invalid email account ID",
      });
    }

    const account = await prisma.emailAccount.findFirst({
      where: {
        id,
        userId: req.user.id,
        isActive: true,
      },
    });

    if (!account) {
      return res.status(404).json({
        status: "error",
        message: "Active sender account not found",
      });
    }

    transporter = createSMTPTransporter(account);

    await transporter.verify();

    return res.status(200).json({
      status: "success",
      message: `SMTP connection verified for ${account.email}`,
    });
  } catch (error) {
    console.error("SMTP verification error:", error);

    return res.status(400).json({
      status: "error",
      message: "SMTP verification failed. Check your SMTP credentials.",
    });
  } finally {
    transporter?.close();
  }
};
