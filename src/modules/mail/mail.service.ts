import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BatchCompletionEmailPayload, SentEmailRecord } from "./interfaces/mail-payload.interface";
import { buildBatchCompletionEmail } from "./templates/batch-completion.template";
import { MAIL_PROVIDER, MailProvider, PreparedEmail } from "./providers/mail-provider";
import { OBJECT_STORAGE, ObjectStorage } from "../storage/object-storage";

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly outbox: SentEmailRecord[] = [];
  constructor(private readonly config: ConfigService,
    @Inject(MAIL_PROVIDER) private readonly provider: MailProvider,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage) {}

  isConfigured() { return this.provider.mode !== "mock"; }
  getOutbox(): SentEmailRecord[] { return [...this.outbox]; }
  clearOutbox() { this.outbox.length = 0; }

  async sendBatchCompletionEmail(payload: BatchCompletionEmailPayload): Promise<SentEmailRecord> {
    let qrImageUrl: string | undefined;
    if (this.provider.mode === "brevo") {
      const key = "qr/" + payload.batchId + ".png";
      await this.storage.put(key, payload.qrBuffer, {
        contentType: "image/png", cacheControl: "public,max-age=3600",
      });
      qrImageUrl = this.config.getOrThrow<string>("PUBLIC_URL").replace(/\/$/, "") + "/" + key;
    }
    const content = buildBatchCompletionEmail({ ...payload, qrImageUrl });
    const filename = "vcraft-qr-" + payload.batchCode + ".png";
    const legacyFrom = this.config.get<string>("MAIL_FROM", "").trim();
    const senderEmail = this.config.get<string>("MAIL_FROM_EMAIL", "").trim() ||
      this.config.get<string>("SMTP_USER", "").trim() || "no-reply@vcraft.local";
    const senderName = this.config.get<string>("MAIL_FROM_NAME", "vCraft · Sắc mộc Đông Hồ");
    const attachments: PreparedEmail["attachments"] = [
      ...(this.provider.mode === "brevo" ? [] : [{
        filename: "inline-" + filename, content: payload.qrBuffer, contentType: "image/png",
        cid: "vcraft-qr-code", contentDisposition: "inline" as const,
      }]),
      { filename, content: payload.qrBuffer, contentType: "image/png", contentDisposition: "attachment" },
    ];
    const from = this.provider.mode === "smtp" && legacyFrom ? legacyFrom : senderName + " <" + senderEmail + ">";
    const info = await this.provider.send({
      ...content, from, senderEmail, senderName, to: payload.to, attachments,
    });
    const record: SentEmailRecord = {
      ...content, from, to: payload.to,
      attachments: attachments.map(attachment => ({
        filename: attachment.filename, cid: attachment.cid,
        size: attachment.content.length, contentType: attachment.contentType,
      })),
      mode: this.provider.mode, messageId: info.messageId, sentAt: new Date().toISOString(),
    };
    if (this.provider.mode === "mock") {
      this.outbox.push(record);
      if (this.outbox.length > 100) this.outbox.shift();
    }
    this.logger.log("Batch email accepted: mode=" + this.provider.mode + " batch=" + payload.batchId);
    return record;
  }
}
