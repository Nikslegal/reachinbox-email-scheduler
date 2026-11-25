import nodemailer from "nodemailer";
import { env } from "./env";

export const createEtherealTransporter = async () => {
  const testAccount = env.ETHEREAL_EMAIL && env.ETHEREAL_PASSWORD
    ? { user: env.ETHEREAL_EMAIL, pass: env.ETHEREAL_PASSWORD }
    : await nodemailer.createTestAccount();
  const transporter = nodemailer.createTransport({
    host: "smtp.ethereal.email", port: 587, secure: false,
    auth: { user: testAccount.user, pass: testAccount.pass },
  });
  console.log("Ethereal test SMTP configured (messages are not delivered to real inboxes)");
  return { transporter, testAccount };
};
