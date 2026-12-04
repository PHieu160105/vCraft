import { ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import nodemailer, { Transporter } from "nodemailer";
import { MailProvider, PreparedEmail } from "./mail-provider";

export class SmtpMailProvider implements MailProvider {
  readonly mode = "smtp" as const;
  private readonly transporter: Transporter;
  constructor(config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: config.getOrThrow<string>("SMTP_HOST"),
      port: Number(config.get("SMTP_PORT") ?? 587),
      secure: String(config.get("SMTP_SECURE") ?? "false") === "true",
      auth: {
        user: config.getOrThrow<string>("SMTP_USER"),
        pass: config.getOrThrow<string>("SMTP_PASS").replace(/\s+/g, ""),
      },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
    });
  }
  async send(message: PreparedEmail) {
    try {
      const info = await this.transporter.sendMail({
        from: message.from, to: message.to, subject: message.subject,
        text: message.text, html: message.html, attachments: message.attachments,
      });
      return { messageId: String(info.messageId) };
    } catch {
      throw new ServiceUnavailableException("Chưa gửi được email. Vui lòng thử lại.");
    }
  }
}
