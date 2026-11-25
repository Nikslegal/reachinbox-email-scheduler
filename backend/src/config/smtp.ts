
import nodemailer from "nodemailer";
import { decrypt } from "../utils/encryption";

interface SMTPAccount {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  encryptedSmtpPassword: string;
}

export const createSMTPTransporter = (account: SMTPAccount) => {
  const password = decrypt(account.encryptedSmtpPassword);

  const transporter = nodemailer.createTransport({
    host: account.smtpHost,
    port: account.smtpPort,
    secure: account.smtpPort === 465,
    auth: {
      user: account.smtpUser,
      pass: password,
    },
  });

  return transporter;
};
