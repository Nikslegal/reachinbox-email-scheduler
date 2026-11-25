
import { Request, Response } from "express";
import { Readable } from "stream";
import csv from "csv-parser";
import path from "path";

export const uploadRecipients = async (
  req: Request,
  res: Response
) => {
  try {
    // Check authentication
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Not authenticated",
      });
    }

    // Check uploaded file
    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: "Please upload a CSV or TXT file",
      });
    }

    const extension = path
      .extname(req.file.originalname)
      .toLowerCase();

    const recipients: string[] = [];
    const invalidRows: number[] = [];
    const seenEmails = new Set<string>();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (extension === ".txt") {
      const lines = req.file.buffer.toString("utf8").split(/\r?\n/);

      lines.forEach((line, index) => {
        const email = line.trim().toLowerCase();

        if (!email) return;

        if (!emailRegex.test(email)) {
          invalidRows.push(index + 1);
          return;
        }

        if (!seenEmails.has(email)) {
          seenEmails.add(email);
          recipients.push(email);
        }
      });

    } else if (extension === ".csv") {
      let rowNumber = 1;
      let emailColumn: string | null = null;

      await new Promise<void>((resolve, reject) => {
        Readable.from(req.file!.buffer)
          .pipe(csv())
          .on("data", (row: Record<string, string>) => {
            rowNumber++;
            if (emailColumn === null) {
              const matchingColumn = Object.keys(row).find((key) =>
                ["email", "emailaddress", "email_address", "recipient", "recipients"]
                  .includes(key.trim().toLowerCase().replace(/[\s_-]/g, ""))
              );
              emailColumn = matchingColumn || Object.keys(row)[0] || null;
            }

            const email = String(emailColumn ? row[emailColumn] : "")
              .trim()
              .toLowerCase();

            if (!emailRegex.test(email)) {
              invalidRows.push(rowNumber);
              return;
            }

            if (!seenEmails.has(email)) {
              seenEmails.add(email);
              recipients.push(email);
            }
          })
          .on("end", resolve)
          .on("error", reject);
      });

    } else {
      return res.status(400).json({
        status: "error",
        message: "Unsupported file format",
      });
    }

    if (recipients.length === 0) {
      return res.status(400).json({
        status: "error",
        message: "No valid email addresses found",
        invalidRows,
      });
    }

    if (recipients.length > 5000) {
      return res.status(400).json({
        status: "error",
        message: "Maximum 5000 unique recipients allowed",
      });
    }

    return res.status(200).json({
      status: "success",
      message: `${extension.substring(1).toUpperCase()} file processed successfully`,
      totalRecipients: recipients.length,
      invalidRows,
      recipients,
    });

  } catch (error) {
    console.error("Recipient processing error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to process recipient file",
    });
  }
};
