
import nodemailer, { Transporter } from "nodemailer";
import { createEtherealTransporter } from "../config/ethereal";
import { createSMTPTransporter } from "../config/smtp";
import { env } from "../config/env";

interface SenderAccount {
  email: string;
  displayName: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  encryptedSmtpPassword: string;
}

interface SendEmailData {
  to: string;
  subject: string;
  body: string;
  senderAccount?: SenderAccount;
  messageId?: string;
}

let transporterPromise: ReturnType<typeof createEtherealTransporter> | null =
  null;

export const sendEmail = async (data: SendEmailData) => {
  try {
    let transporter: Transporter;
    let from: string;
    let isEthereal = false;

    if (env.EMAIL_TRANSPORT === "smtp") {
      if (!data.senderAccount) throw new Error("SMTP mode requires a configured sender account");
      transporter = createSMTPTransporter(data.senderAccount);
      from = data.senderAccount.displayName
        ? `"${data.senderAccount.displayName}" <${data.senderAccount.email}>`
        : data.senderAccount.email;
    } else {
      if (!transporterPromise) transporterPromise = createEtherealTransporter();
      const ethereal = await transporterPromise;
      transporter = ethereal.transporter;
      from = data.senderAccount
        ? (data.senderAccount.displayName
            ? `"${data.senderAccount.displayName}" <${data.senderAccount.email}>`
            : data.senderAccount.email)
        : `"Reachinbox Scheduler" <${ethereal.testAccount.user}>`;
      isEthereal = true;
    }

    const info = await transporter.sendMail({
      from,
      to: data.to,
      subject: data.subject,
      messageId: data.messageId,
      text: data.body,
      html: `<p>${data.body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`,
    });

    const previewUrl = isEthereal
      ? nodemailer.getTestMessageUrl(info)
      : null;

    console.log("Email sent successfully!");
    console.log("Message ID:", info.messageId);

    if (previewUrl) {
      console.log("Preview URL:", previewUrl);
    }

    return {
      success: true,
      messageId: info.messageId,
      previewUrl,
    };
  } catch (error) {
    console.error("Email sending failed:", error);
    throw error;
  }
};
