export const MAIL_PROVIDER = Symbol("MAIL_PROVIDER");
export interface PreparedEmail {
  from: string;
  senderEmail: string;
  senderName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: {
    filename: string;
    content: Buffer;
    contentType: string;
    cid?: string;
    contentDisposition?: "inline" | "attachment";
  }[];
}
export interface MailProvider {
  readonly mode: "smtp" | "brevo" | "mock";
  send(message: PreparedEmail): Promise<{ messageId?: string }>;
}
