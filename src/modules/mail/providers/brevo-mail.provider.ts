import { BadGatewayException, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { MailProvider, PreparedEmail } from "./mail-provider";

export class BrevoMailProvider implements MailProvider {
  readonly mode = "brevo" as const;
  private readonly key: string;
  private readonly logger = new Logger(BrevoMailProvider.name);
  constructor(config: ConfigService, private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = 10000) {
    this.key = config.getOrThrow<string>("BREVO_API_KEY");
  }
  async send(message: PreparedEmail) {
    try {
      const response = await this.fetcher("https://api.brevo.com/v3/smtp/email", {
        method: "POST", signal: AbortSignal.timeout(this.timeoutMs), redirect: "error",
        headers: { "api-key": this.key, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { email: message.senderEmail, name: message.senderName },
          to: [{ email: message.to }], subject: message.subject,
          htmlContent: message.html, textContent: message.text,
          attachment: message.attachments.map(attachment => ({
            name: attachment.filename, content: attachment.content.toString("base64"),
          })),
        }),
      });
      if (!response.ok) {
        this.logger.warn("Brevo rejected email: status=" + response.status);
        await response.body?.cancel();
        if (response.status >= 400 && response.status < 500 && response.status !== 429)
          throw new BadGatewayException("Cấu hình gửi email chưa hợp lệ");
        throw new ServiceUnavailableException("Dịch vụ email đang bận. Vui lòng thử lại sau.");
      }
      const result = await response.json();
      if (typeof result.messageId !== "string") throw new Error("Invalid mail response");
      return { messageId: result.messageId };
    } catch (error) {
      if (error instanceof BadGatewayException || error instanceof ServiceUnavailableException) throw error;
      // Timeouts have unknown outcomes. Do not automatically replay this POST.
      throw new ServiceUnavailableException("Chưa xác nhận được việc gửi email. Kiểm tra trước khi gửi lại.");
    }
  }
}
